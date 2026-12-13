import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  SCHEMA_VERSION, buildPromptInputHash, buildRetrievalContextHash, categoriseHorizonRisks, computeMetaConfidence,
  normalizeCompanyName, nowISO, resolveEntity, resolveSignalId, scoreToLevel, type EvidenceRef,
} from '@/lib/intelligence'
import type { ThemeStats } from '@/lib/intelligence/evidence'
import { detectRetrievalPoisoning, enforceSourceDiversityMaximum } from '@/lib/intelligence/signals'
import { calculateConfidence, checkCrossAnalysisConsistency, scoreStructuralQuality, validateStructure } from '@/lib/quality-gate'
import { runConsistencyEval } from '@/lib/evals/consistency-eval'
import { runGroundingEval } from '@/lib/evals/grounding-eval'
import { buildEvalSummary, runRegressionEval } from '@/lib/evals/regression-eval'
import { runStructuralEval } from '@/lib/evals/structural-eval'
import { MODELS, PROVIDER } from '@/lib/groq'
import type { ScrapedReview, StoredReview } from '@/lib/reviews/types'
import { JOB_PIPELINE, type JobRow, type JobState } from './state'

const PROMPT_VERSION = 'analysis-v5-grounded'
const SOURCE         = 'play_store'
const PAGE           = 1000
const EVIDENCE_SECTIONS = ['money_engine', 'retention_architecture', 'moat_analysis', 'demand_quality', 'failure_surface', 'strategic_opportunity']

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

function buildReport(job: JobRow, state: JobState, stats: ThemeStats[]) {
  const analysis   = state.analysis as Record<string, any>
  const reviews    = state.reviews as StoredReview[]
  const { ceo = null, investment = null } = state
  const company    = job.companies
  const reviewCount = Object.keys(state.labels ?? {}).length

  const refs = enforceSourceDiversityMaximum(
    EVIDENCE_SECTIONS.flatMap(key => (analysis[key]?.evidence_refs ?? []) as EvidenceRef[]))
  const structural  = runStructuralEval(analysis)
  const grounding   = runGroundingEval(analysis, new Map(reviews.map(r => [r.id, r.text])))
  const consistency = runConsistencyEval(analysis, ceo, investment)
  const regression  = runRegressionEval(analysis, investment, company.slug)
  const quality     = scoreStructuralQuality(analysis)
  const harmony     = checkCrossAnalysisConsistency(analysis, ceo, investment)
  const poisoning   = detectRetrievalPoisoning(reviews)
  const entity      = resolveEntity(normalizeCompanyName(company.name))
  const signalTypes = [...new Set(stats.map(t => t.signal_type))]

  const confidence = calculateConfidence({
    reviewCount, sourceCount: 1, clusterCount: stats.length, signalVariety: signalTypes.length, newsPresent: false,
    qualityGatePassed: quality.pass, dataAgeHours: 0, structureValid: validateStructure(analysis).valid, fullyGrounded: grounding.passed,
  })
  const clusterNames  = stats.map(t => t.name)
  const retrievalHash = buildRetrievalContextHash(reviews.map(r => r.id), clusterNames)

  const row = {
    company_id:             company.id,
    one_line_insight:       analysis.one_line_insight,
    core_narrative:         analysis.core_narrative,
    ...Object.fromEntries(EVIDENCE_SECTIONS.map(key => [key, analysis[key]])),
    explore_card_insight:   analysis.explore_hook,
    decision_prompt:        analysis.decision_prompt,
    evidence_refs:          refs,
    contradictions:         analysis.contradictions,
    unknown_areas:          analysis.unknown_areas,
    missing_critical_signals: analysis.missing_critical_signals,
    investor_readiness:     investment?.investor_readiness ?? {},
    ceo_playbook:           ceo,
    investment_analysis:    investment,
    // Trends need two comparable snapshots (SPEC 4.5); until then, say nothing.
    delta_analysis:         { hasPriorData: false, analysisDate: nowISO(), signals: [], overallShift: 'largely_stable', headline: 'First snapshot', watchList: [] },
    horizon_risks:          categoriseHorizonRisks(analysis),
    confidence_score:       confidence.score,
    confidence_level:       scoreToLevel(confidence.score),
    confidence_breakdown:   confidence.breakdown,
    confidence_explanation: confidence.explanation,
    review_count:           reviewCount,
    source_count:           1,
    data_sources:           [SOURCE],
    pipeline_version:       JOB_PIPELINE,
    prompt_version:         PROMPT_VERSION,
    schema_version:         SCHEMA_VERSION,
    generated_by:           { model: MODELS.analysis, labelModel: MODELS.classify, provider: PROVIDER, promptVersion: PROMPT_VERSION },
    retrieval_context_hash: retrievalHash,
    prompt_input_hash:      buildPromptInputHash(retrievalHash, PROMPT_VERSION, clusterNames, { pass: 3 }),
    signal_canonical_ids:   clusterNames.map(resolveSignalId),
    harmonization_passed:   harmony.consistent,
    harmonization_issues:   harmony.issues,
    poisoning_detected:     poisoning.detected,
    poisoning_signals:      poisoning.signals,
    meta_confidence:        computeMetaConfidence({
      sourceCount: 1, sourceTypes: signalTypes, contradictions: analysis.contradictions, unknowns: analysis.unknown_areas,
      reviewCount, qualityScore: quality.qualityScore,
    }),
    canonical_entity_id:    entity?.canonicalEntityId ?? null,
    zod_validation_passed:  analysis.insufficient_sections.length === 0,
    zod_errors:             analysis.validation_errors,
    quality_gate_passed:    structural.passed && grounding.passed,
    eval_summary:           buildEvalSummary({ structural, grounding, consistency, regression, promptVersion: PROMPT_VERSION, pipelineVersion: JOB_PIPELINE }),
    cache_status:           'fresh',
    generated_at:           nowISO(),
  }
  return { row, confidence: confidence.score, grounding, structural }
}

/** Supporting tables: useful, but a failure here must not throw away a finished report. */
async function saveSupportingRows(job: JobRow, state: JobState, stats: ThemeStats[], confidence: number) {
  const companyId = job.companies.id
  const analysis  = state.analysis as Record<string, any>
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
      company_id: companyId, hook_line: analysis.explore_hook, sub_line: analysis.one_line_insight,
      category: job.companies.category, confidence_score: confidence, last_updated: nowISO(),
    }, { onConflict: 'company_id' })],
    ['company', () => supabaseAdmin.from('companies').update({ last_analyzed_at: nowISO() }).eq('id', companyId)],
  ]
  for (const [label, run] of steps) {
    const { error } = await run()
    if (error) console.error(`[persist:${state.correlationId}] ${label}: ${error.message}`)
  }
}

export async function persistReport(job: JobRow, state: JobState, stats: ThemeStats[]) {
  const report = buildReport(job, state, stats)
  must('xray_results save', await supabaseAdmin.from('xray_results').upsert(report.row, { onConflict: 'company_id' }))
  await saveSupportingRows(job, state, stats, report.confidence)
  return { grounding: report.grounding, structural: report.structural }
}
