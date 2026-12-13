export interface QueueEntry {
  id:          string
  company_id:  string
  source:      'visitor' | 'refresh' | 'library'
  status:      'queued' | 'running' | 'done' | 'failed'
  job_id:      string | null
  attempts:    number
  not_before:  string | null
  last_error:  string | null
  created_at:  string
  started_at:  string | null
  finished_at: string | null
}

interface JobOutcome { status: string; error_message: string | null; metadata: { quotaPaused?: boolean; notBefore?: number; retryable?: boolean } | null }

const MAX_BACKGROUND_ATTEMPTS = 3
const MAX_QUOTA_PAUSES        = 8
const RETRY_AFTER_MS          = 60 * 60_000
const ORPHAN_AFTER_MS         = 5 * 60_000

/** What should happen to a running queue entry, given its job. Null means leave it running. */
export function decideSettlement(entry: QueueEntry, job: JobOutcome | null, now: number): Partial<QueueEntry> | null {
  const at = (ms: number) => new Date(ms).toISOString()
  if (!job) {
    const isOrphan = !entry.started_at || new Date(entry.started_at).getTime() < now - ORPHAN_AFTER_MS
    return isOrphan ? { status: 'queued', job_id: null, started_at: null } : null
  }
  if (job.status === 'completed') return { status: 'done', finished_at: at(now), last_error: null }
  if (job.status === 'failed') {
    const canRetry = entry.source !== 'visitor' && job.metadata?.retryable !== false && entry.attempts < MAX_BACKGROUND_ATTEMPTS
    return canRetry
      ? { status: 'queued', job_id: null, not_before: at(now + RETRY_AFTER_MS), last_error: job.error_message }
      : { status: 'failed', finished_at: at(now), last_error: job.error_message }
  }
  if (job.metadata?.quotaPaused) {
    if (entry.attempts >= MAX_QUOTA_PAUSES) return { status: 'failed', finished_at: at(now), last_error: 'AI quota ran out too many times.' }
    // Keeps its job, so it resumes from the last checkpoint. The unfinished start gives its slot back.
    return { status: 'queued', started_at: null, not_before: at(job.metadata.notBefore ?? now) }
  }
  return null
}
