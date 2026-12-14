import { computeThemeStats, pickCandidates, type EvidenceContext } from '@/lib/intelligence/evidence'
import { reportableThemes } from '@/lib/founder/build'
import { momentPool } from '@/lib/founder/moments'
import { nowISO } from '@/lib/intelligence'
import {
  DailyLimitError, LABEL_BATCH_SIZE, MOMENT_BATCH_SIZE, PauseError, checkClaims, checkQuotes, claimBatches, discoverThemes,
  findMoments, findOpenings, labelBatch, writeFindings, type CallContext,
} from '@/lib/groq'
import { scrapeReviews, ScrapeError } from '@/lib/reviews/scrape'
import { LeaseLostError, claimJob, isRunnable, loadJob, saveJob, type JobRow, type JobState } from './state'
import { persistReport, storeReviews } from './persist'

/** Vercel's limit is 300s (maxDuration on the routes). Stop early enough to save and hand over. */
const RUN_BUDGET_MS = 270_000
const MIN_THEMES_FOR_REPORT = 3

class PipelineError extends Error {
  readonly code: string
  readonly stage: string
  readonly retryable: boolean
  constructor(code: string, stage: string, message: string, retryable: boolean) {
    super(message)
    this.name = 'PipelineError'
    this.code = code
    this.stage = stage
    this.retryable = retryable
  }
}

interface Run { job: JobRow; state: JobState; ctx: CallContext }
type Columns = Record<string, unknown>

async function checkpoint(run: Run, patch: Partial<JobState>, columns: Columns) {
  const state = { ...run.state, ...patch, usage: run.ctx.usage, events: run.ctx.events }
  run.state = await saveJob(run.job.id, state, columns)
}

async function collectReviews(run: Run) {
  const { companies: company } = run.job
  if (!company.app_id_android) throw new PipelineError('app_not_found', 'scraping', `No Google Play app is linked to ${company.name}.`, false)
  await checkpoint(run, {}, { status: 'scraping', current_step: 'Collecting Google Play reviews', progress_percent: 5 })
  const { reviews, snapshot } = await scrapeReviews(company.app_id_android)
  const stored = await storeReviews(company.id, company.app_id_android, reviews)
  await checkpoint(run, { reviews: stored, snapshot: { ...snapshot, analysed: stored.length } }, {
    status: 'classifying', current_step: 'Finding the themes users talk about', progress_percent: 15, review_count: stored.length,
  })
}

async function tagReviews(run: Run) {
  const reviews = run.state.reviews!
  if (!run.state.themes) {
    const { name, category } = run.job.companies
    const themes = await discoverThemes(name, category ?? 'Consumer App', reviews, run.ctx)
    await checkpoint(run, { themes, labels: {} }, { progress_percent: 20, current_step: `Reading reviews: 0 of ${reviews.length}` })
  }
  const attempted = new Set(Object.keys(run.state.labels ?? {}).map(Number))
  const pending   = reviews.map((_, i) => i).filter(i => !attempted.has(i))
  for (let i = 0; i < pending.length; i += LABEL_BATCH_SIZE) {
    const batch  = await labelBatch(run.state.themes!, reviews, pending.slice(i, i + LABEL_BATCH_SIZE), run.ctx)
    const labels = { ...run.state.labels, ...batch }
    const done   = Object.keys(labels).length
    await checkpoint(run, { labels }, {
      status: 'classifying', current_step: `Reading reviews: ${done} of ${reviews.length}`,
      progress_percent: 20 + Math.round((done / reviews.length) * 45),
    })
  }
}

/** Each AI answer is saved as soon as it arrives, so a pause never pays for the same work twice. */
async function readMoments(run: Run) {
  const reviews = run.state.reviews!
  const { name } = run.job.companies
  const pool = momentPool(reviews, name)
  while ((run.state.momentsRead ?? 0) < pool.length) {
    const from  = run.state.momentsRead ?? 0
    const found = await findMoments(name, pool.slice(from, from + MOMENT_BATCH_SIZE), reviews, run.ctx)
    await checkpoint(run, { moments: [...(run.state.moments ?? []), ...found], momentsRead: from + MOMENT_BATCH_SIZE }, {
      progress_percent: 72 + Math.round(Math.min(1, (from + MOMENT_BATCH_SIZE) / pool.length) * 8),
    })
  }
}

async function writeAndCheck(run: Run, context: EvidenceContext) {
  const { name, category } = run.job.companies
  const sector = category ?? 'Consumer App'
  if (!run.state.draft) {
    await checkpoint(run, {}, { current_step: 'Working out what to fix first', progress_percent: 82 })
    await checkpoint(run, { draft: await writeFindings(name, sector, context, run.ctx) }, { current_step: 'Checking every claim against its reviews', progress_percent: 86 })
  }
  const batches = claimBatches(run.state.draft!.claims)
  while ((run.state.claimsChecked ?? 0) < batches.length) {
    const done   = run.state.claimsChecked ?? 0
    const proven = await checkClaims(name, batches[done], context.reviews, run.ctx)
    await checkpoint(run, { proven: [...(run.state.proven ?? []), ...proven], claimsChecked: done + 1 }, {
      progress_percent: 86 + Math.round(((done + 1) / batches.length) * 6),
    })
  }
  if (!run.state.openings) {
    const openings = await findOpenings(name, sector, context, run.ctx)
    await checkpoint(run, { openings }, { current_step: 'Saving the report', progress_percent: 96 })
  }
}

async function writeReport(run: Run) {
  const reviews = run.state.reviews!
  const labels  = run.state.labels!
  const counted = computeThemeStats(run.state.themes!, labels, reviews)
  if (!run.state.quoteCheck) {
    await checkpoint(run, {}, { status: 'analyzing', current_step: 'Checking quotes against their themes', progress_percent: 67 })
    const quoteCheck = await checkQuotes({ stats: counted, candidates: pickCandidates(counted, labels, reviews), labels, reviews }, run.ctx)
    await checkpoint(run, { quoteCheck }, { current_step: 'Finding who is leaving and which rivals they name', progress_percent: 72 })
  }
  const { candidates, droppedThemes, accuracy } = run.state.quoteCheck!
  const stats = reportableThemes(counted, droppedThemes)
  if (stats.length < MIN_THEMES_FOR_REPORT) {
    throw new PipelineError('insufficient_evidence', 'analysis', `Only ${stats.length} clear themes in ${reviews.length} reviews. That is too little for an honest report.`, false)
  }
  await readMoments(run)
  await writeAndCheck(run, { stats, candidates, labels, reviews })

  const { problems, quoteCount } = await persistReport(run.job, run.state, stats)
  // Keep the snapshot (trends will need it) and the accounting; reviews already live in raw_data.
  const { correlationId, pipeline, source, lease } = run.state
  const snapshot = { ...run.state.snapshot!, quoteAccuracy: accuracy, themes: stats.map(t => ({ name: t.name, kind: t.kind, count: t.count, percentage: t.percentage })) }
  await saveJob(run.job.id, { correlationId, pipeline, source, lease, snapshot, events: [], usage: run.ctx.usage }, {
    status: 'completed', current_step: 'Report ready', progress_percent: 100, completed_at: nowISO(),
  }, { release: true })
  console.log(`[job:${correlationId}] done: ${quoteCount} quotes, ${problems.length ? `problems: ${problems.join('; ')}` : 'all checks passed'}`)
}

function describeFailure(error: unknown, state: JobState) {
  if (error instanceof PipelineError) return { code: error.code, stage: error.stage, message: error.message, retryable: error.retryable }
  if (error instanceof ScrapeError)   return { code: error.code, stage: 'scraping', message: error.message, retryable: error.retryable }
  return {
    code:    state.reviews ? 'analysis_generation_failed' : 'scraper_internal_error',
    stage:   state.reviews ? 'analysis' : 'scraping',
    message: 'We could not finish this report. Nothing was saved, so please try again.',
    retryable: true,
  }
}

async function handleStop(run: Run, error: unknown) {
  if (error instanceof LeaseLostError) return // A newer worker owns the job now.
  const state = { ...run.state, usage: run.ctx.usage, events: run.ctx.events }

  if (error instanceof PauseError) {
    await saveJob(run.job.id, { ...state, notBefore: Date.now() + error.resumeInMs }, {}, { release: true })
    console.log(`[job:${state.correlationId}] ${error.message}`)
    return
  }
  if (error instanceof DailyLimitError) {
    await saveJob(run.job.id, { ...state, quotaPaused: true, notBefore: Date.now() + error.resumeInMs },
      { current_step: 'Waiting for AI quota to refill' }, { release: true })
    console.log(`[job:${state.correlationId}] daily AI quota used up, resuming later`)
    return
  }
  console.error(`[job:${state.correlationId}] failed:`, error)
  const { code, stage, message, retryable } = describeFailure(error, state)
  const detail = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500)
  const { reviews: _r, labels: _l, ...rest } = state
  await saveJob(run.job.id, { ...rest, error_code: code, failed_stage: stage, retryable, error_detail: detail } as JobState, {
    status: 'failed', error_message: message, completed_at: nowISO(),
  }, { release: true })
}

/** Runs as much of a job as fits in one invocation. Safe to call repeatedly and concurrently. */
export async function runJob(jobId: string, budgetMs = RUN_BUDGET_MS): Promise<void> {
  const deadline = Date.now() + budgetMs
  const job = await loadJob(jobId)
  if (!job || !isRunnable(job)) return
  const state = await claimJob(job)
  if (!state) return

  const run: Run = {
    job, state,
    ctx: { deadline, source: state.source, usage: [...(state.usage ?? [])], events: [...(state.events ?? [])], heartbeat: async () => { await checkpoint(run, {}, {}) } },
  }
  try {
    if (!run.state.reviews) await collectReviews(run)
    if (Object.keys(run.state.labels ?? {}).length < run.state.reviews!.length) await tagReviews(run)
    await writeReport(run)
  } catch (error) {
    await handleStop(run, error).catch(e => console.error(`[job:${jobId}] could not record stop:`, e))
  }
}
