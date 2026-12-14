import { supabaseAdmin } from '@/lib/supabase-admin'
import { SCHEMA_VERSION, buildPromptInputHash, buildRetrievalContextHash, normalizeCompanyName, nowISO, resolveEntity, resolveSignalId } from '@/lib/intelligence'
import type { ThemeStats } from '@/lib/intelligence/evidence'
import { detectRetrievalPoisoning } from '@/lib/intelligence/signals'
import { buildFounderReport, findReportProblems, quotesIn } from '@/lib/founder/build'
import type { FounderReport } from '@/lib/founder/types'
import { MODELS, PROVIDER } from '@/lib/groq'
import type { ScrapedReview, StoredReview } from '@/lib/reviews/types'
import { JOB_PIPELINE, type JobRow, type JobState } from './state'

const PROMPT_VERSION = 'founder-v1'
const SOURCE         = 'play_store'
const PAGE           = 1000

/** supabase-js returns errors instead of throwing, which is how failed writes used to go unnoticed. */
function must<T extends { error: { message: string } | null }>(label: string, result: T): T {
  if (result.error) throw new Error(`${label}: ${result.error.message}`)
  return result
}

/** Saves reviews, then reads back their row ids so every quote can point at a stored review. */
export async function storeReviews(companyId: string, appId: string, reviews: ScrapedReview[]): Promise<StoredReview[]> {
  must('raw_data save', await supabaseAdmin.from('raw_data').upsert(
    reviews.map(r => ({
      company_id: companyId, source: SOURCE, content: r.text, rating: r.rating,
      url: r.playId ? `https://play.google.com/store/apps/details?id=${appId}&reviewId=${encodeURIComponent(r.playId)}` : null,
    })),
    { onConflict: 'company_id,source,content_hash', ignoreDuplicates: true },
  ))

  const idByText = new Map<string, string>()
  for (let from = 0; ; from += PAGE) {
    const { data } = must('raw_data read', await supabaseAdmin.from('raw_data').select('id, content')
      .eq('company_id', companyId).eq('source', SOURCE).order('id').range(from, from + PAGE - 1))
    data?.forEach(row => idByText.set(row.content, row.id))
    if (!data || data.length < PAGE) break
  }

  const stored = reviews.flatMap(r => { const id = idByText.get(r.text); return id ? [{ ...r, id }] : [] })
  if (stored.length < reviews.length * 0.9) throw new Error(`raw_data save: only ${stored.length} of ${reviews.length} reviews were stored`)
  return stored
}

/** The one fact worth a click: the most common complaint, or the top praise if there is none. */
function exploreHook({ complaints, praise, sample }: FounderReport): string {
  const top = complaints[0] ?? praise[0]
  return `${top.name}: ${top.count} of ${sample.read} reviews`
}

/** Columns from the earlier investor report are left as they are; the page reads founder_report first. */
function buildRow(job: JobRow, reviews: StoredReview[], stats: ThemeStats[], report: FounderReport, problems: string[]) {
  const names         = stats.map(t => t.name)
  const retrievalHash = buildRetrievalContextHash(reviews.map(r => r.id), names)
  const poisoning     = detectRetrievalPoisoning(reviews)
  return {
    company_id:             job.companies.id,
    founder_report:         report,
    one_line_insight:       report.verdict,
    explore_card_insight:   exploreHook(report),
    review_count:           reviews.length,
    source_count:           1,
    data_sources:           [SOURCE],
    pipeline_version:       JOB_PIPELINE,
    prompt_version:         PROMPT_VERSION,
    schema_version:         SCHEMA_VERSION,
    generated_by:           { model: MODELS.analysis, labelModel: MODELS.classify, provider: PROVIDER, promptVersion: PROMPT_VERSION },
    retrieval_context_hash: retrievalHash,
    prompt_input_hash:      buildPromptInputHash(retrievalHash, PROMPT_VERSION, names, { pass: 3 }),
    signal_canonical_ids:   names.map(resolveSignalId),
    poisoning_detected:     poisoning.detected,
    poisoning_signals:      poisoning.signals,
    canonical_entity_id:    resolveEntity(normalizeCompanyName(job.companies.name))?.canonicalEntityId ?? null,
    quality_gate_passed:    problems.length === 0,
    eval_summary:           { problems, quotes: quotesIn(report).length, pipelineVersion: JOB_PIPELINE },
    cache_status:           'fresh',
    generated_at:           nowISO(),
  }
}

/** Supporting tables: useful, but a failure here must not throw away a finished report. */
async function saveSupportingRows(job: JobRow, state: JobState, stats: ThemeStats[], report: FounderReport) {
  const companyId = job.companies.id
  const reviews   = state.reviews as StoredReview[]
  const typeOf    = new Map(stats.map(t => [t.id, t]))

  const steps: Array<[string, () => PromiseLike<{ error: { message: string } | null }>]> = [
    ['clusters clear', () => supabaseAdmin.from('clusters').delete().eq('company_id', companyId)],
    ['clusters', () => supabaseAdmin.from('clusters').insert(stats.map(t => ({
      company_id: companyId, cluster_name: t.name, percentage: t.percentage, summary: t.definition,
      signal_types: [t.signal_type], evidence_count: t.count, trend: 'unknown',
    })))],
    ['signals', () => supabaseAdmin.from('signals').insert(
      Object.entries(state.labels ?? {}).flatMap(([n, ids]) => {
        const theme = typeOf.get(ids[0])
        return theme ? [{
          company_id: companyId, signal_type: theme.signal_type, text: reviews[Number(n)].text.slice(0, 500),
          source: SOURCE, canonical_signal_id: resolveSignalId(theme.name),
        }] : []
      }))],
    ['telemetry', () => supabaseAdmin.from('telemetry_events').insert(state.events.map(e => ({
      company_id: companyId, job_id: job.id, event_type: e.eventType, pass_name: e.passName, latency_ms: Math.round(e.latencyMs),
      token_estimate: e.tokenEstimate ?? null, error_message: e.error ?? null, occurred_at: e.timestamp,
    })))],
    ['explore card', () => supabaseAdmin.from('explore_cards').upsert({
      company_id: companyId, hook_line: exploreHook(report), sub_line: report.verdict,
      category: job.companies.category, confidence_score: null, last_updated: nowISO(),
    }, { onConflict: 'company_id' })],
    ['company', () => supabaseAdmin.from('companies').update({ last_analyzed_at: nowISO() }).eq('id', companyId)],
  ]
  for (const [label, run] of steps) {
    const { error } = await run()
    if (error) console.error(`[persist:${state.correlationId}] ${label}: ${error.message}`)
  }
}

export async function persistReport(job: JobRow, state: JobState, stats: ThemeStats[]) {
  const reviews = state.reviews!
  const report  = buildFounderReport({
    app: job.companies.name, stats, reviews, candidates: state.quoteCheck!.candidates, snapshot: state.snapshot!,
    moments: state.moments ?? [], draft: state.draft!, proven: state.proven ?? [], openings: state.openings ?? [],
  })
  const problems = findReportProblems(report, new Map(reviews.map(r => [r.id, r.text])))
  must('xray_results save', await supabaseAdmin.from('xray_results')
    .upsert(buildRow(job, reviews, stats, report, problems), { onConflict: 'company_id' }))
  await saveSupportingRows(job, state, stats, report)
  return { problems, quoteCount: quotesIn(report).length }
}
