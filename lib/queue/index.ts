import { supabaseAdmin } from '@/lib/supabase-admin'
import { generateCorrelationId } from '@/lib/correlation'
import { runJob } from '@/lib/pipeline/run'
import { ACTIVE_STATUSES, JOB_MAX_AGE_MS, isRunnable, loadJob, newJobState } from '@/lib/pipeline/state'
import { LIBRARY_CAP, TOTAL_CAP, estimateWaitMs } from './estimate'
import { decideSettlement, type QueueEntry } from './settle'

export type { QueueEntry } from './settle'

const UNIQUE_VIOLATION = '23505'
const DAY_MS = 24 * 60 * 60_000
const OPEN   = ['queued', 'running']

function must<T>(label: string, { data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(`${label}: ${error.message}`)
  return data
}

export async function findOpenEntry(companyId: string): Promise<QueueEntry | null> {
  return must('queue read', await supabaseAdmin.from('report_queue').select('*')
    .eq('company_id', companyId).in('status', OPEN).maybeSingle()) as QueueEntry | null
}

/** Adds an app, or reuses its open entry. A visitor asking for a waiting library app moves it up. */
export async function enqueue(companyId: string, source: QueueEntry['source'], position = 0): Promise<QueueEntry> {
  const { data, error } = await supabaseAdmin.from('report_queue')
    .insert({ company_id: companyId, source, position }).select('*').single()
  if (data) return data as QueueEntry
  if (error?.code !== UNIQUE_VIOLATION) throw new Error(`queue add: ${error?.message}`)

  const open = await findOpenEntry(companyId)
  if (!open) return enqueue(companyId, source, position) // It finished between the two queries.
  if (source !== 'visitor' || open.source === 'visitor') return open
  return must('queue upgrade', await supabaseAdmin.from('report_queue')
    .update({ source }).eq('id', open.id).select('*').single()) as QueueEntry
}

async function settle(entry: QueueEntry): Promise<boolean> {
  const job   = entry.job_id ? await loadJob(entry.job_id) : null
  const patch = decideSettlement(entry, job, Date.now())
  if (!patch) return false
  must('queue settle', await supabaseAdmin.from('report_queue').update(patch).eq('id', entry.id).eq('status', 'running').select('id'))
  return true
}

async function readRunning(): Promise<QueueEntry[]> {
  return must('queue read', await supabaseAdmin.from('report_queue').select('*').eq('status', 'running')) as QueueEntry[]
}

async function attachJob(entry: QueueEntry, slug: string): Promise<string> {
  if (entry.job_id) {
    const job = await loadJob(entry.job_id)
    if (job && ACTIVE_STATUSES.includes(job.status)) return job.id
  }
  const job = must('job create', await supabaseAdmin.from('jobs').insert({
    company_id: entry.company_id, status: 'scraping', current_step: 'Collecting Google Play reviews', progress_percent: 5,
    timeout_at: new Date(Date.now() + JOB_MAX_AGE_MS).toISOString(),
    metadata:   newJobState(generateCorrelationId(slug), entry.source),
  }).select('id').single()) as { id: string }
  must('queue attach', await supabaseAdmin.from('report_queue').update({ job_id: job.id }).eq('id', entry.id).select('id'))
  return job.id
}

/** Decides what should run now. Returns the job to work on, or null if nothing can start. */
export async function nextJob(): Promise<{ jobId: string; companyId: string } | null> {
  for (const entry of await readRunning()) {
    if (await settle(entry)) continue
    const job = entry.job_id ? await loadJob(entry.job_id) : null
    return job && isRunnable(job) ? { jobId: job.id, companyId: entry.company_id } : null
  }
  const claimed = must('queue claim', await supabaseAdmin.rpc('claim_next_report', { p_total_cap: TOTAL_CAP, p_library_cap: LIBRARY_CAP })) as QueueEntry[]
  const entry = claimed?.[0]
  if (!entry) return null
  const company = must('company read', await supabaseAdmin.from('companies').select('slug').eq('id', entry.company_id).single()) as { slug: string }
  return { jobId: await attachJob(entry, company.slug), companyId: entry.company_id }
}

/** Runs a job as far as this invocation allows, then records the outcome in the queue. */
export async function workOn(jobId: string): Promise<void> {
  await runJob(jobId)
  for (const entry of (await readRunning()).filter(e => e.job_id === jobId)) await settle(entry)
}

/** For background callers: start or resume whatever is due. */
export async function advanceQueue(): Promise<void> {
  try {
    const next = await nextJob()
    if (next) await workOn(next.jobId)
  } catch (error) {
    console.error('[queue]', error)
  }
}

export async function estimateEntryWait(entry: QueueEntry): Promise<{ ahead: number; waitMs: number }> {
  const now  = Date.now()
  const rows = must('queue read', await supabaseAdmin.from('report_queue').select('id, source, status, created_at, started_at')
    .or(`status.in.(queued,running),started_at.gt.${new Date(now - DAY_MS).toISOString()}`)) as QueueEntry[]
  const others = rows.filter(r => r.id !== entry.id)
  const ahead  = others.filter(r => r.status === 'running' ||
    (r.status === 'queued' && r.source === 'visitor' && r.created_at < entry.created_at)).length
  const startedAt = others.filter(r => r.started_at && r.status !== 'running').map(r => new Date(r.started_at!).getTime())
  return { ahead, waitMs: estimateWaitMs({ now, startedAt, ahead, notBefore: entry.not_before ? new Date(entry.not_before).getTime() : 0 }) }
}
