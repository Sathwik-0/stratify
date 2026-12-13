export const runtime = 'nodejs'
export const maxDuration = 300

import { after, type NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { parseDbTimestamp } from '@/lib/time'
import { advanceQueue, workOn } from '@/lib/queue'
import { ACTIVE_STATUSES, JOB_MAX_AGE_MS, JOB_PIPELINE, isRunnable, loadJob, type JobRow } from '@/lib/pipeline/state'

/** Reports progress and, if no worker is on the job (it timed out or was waiting), restarts it. */
export async function POST(req: NextRequest) {
  const { allowed, limit } = await checkRateLimit(req, '/api/xray/poll')
  if (!allowed) return rateLimitResponse(limit)

  try {
    const { jobId } = await req.json().catch(() => ({}))
    if (typeof jobId !== 'string' || !jobId) return Response.json({ error: 'jobId required' }, { status: 400 })

    const job = await loadJob(jobId)
    if (!job) return Response.json({ error: 'Job not found' }, { status: 404 })

    if (job.status === 'completed') return Response.json({ status: 'completed' })
    if (job.status === 'failed')    return Response.json(failureBody(job))

    const isAbandoned = Date.now() - parseDbTimestamp(job.created_at) > JOB_MAX_AGE_MS
    if (isAbandoned || job.metadata?.pipeline !== JOB_PIPELINE) return Response.json(await expireJob(job))

    // Out of daily quota: the queue decides when it continues, so the page shows its place there.
    if (job.metadata.quotaPaused) {
      after(advanceQueue)
      return Response.json({ status: 'queued' })
    }
    if (isRunnable(job)) after(() => workOn(jobId))

    return Response.json({
      status:        job.status,
      step:          job.current_step,
      progress:      job.progress_percent ?? 0,
      reviewCount:   job.review_count ?? 0,
      isWaiting:     (job.metadata.notBefore ?? 0) > Date.now(),
      correlationId: job.metadata.correlationId,
    })
  } catch (error) {
    // A database blip should not end the visitor's wait: the job itself is unaffected.
    console.error('[poll]', error)
    return Response.json({ error: 'Could not check progress. Retrying.', retryable: true }, { status: 503 })
  }
}

function failureBody(job: JobRow) {
  return {
    status:        'failed',
    error:         job.error_message,
    errorCode:     job.metadata?.error_code ?? 'unknown',
    stage:         job.metadata?.failed_stage ?? 'scraping',
    retryable:     job.metadata?.retryable ?? true,
    correlationId: job.metadata?.correlationId ?? job.id,
  }
}

async function expireJob(job: JobRow) {
  const message  = 'This analysis took too long and was stopped. Please start it again.'
  const metadata = { ...job.metadata, error_code: 'job_expired', failed_stage: 'analysis', retryable: true }
  const { error } = await supabaseAdmin.from('jobs')
    .update({ status: 'failed', error_message: message, completed_at: new Date().toISOString(), metadata })
    .eq('id', job.id).in('status', ACTIVE_STATUSES)
  if (error) throw new Error(error.message)
  return failureBody({ ...job, error_message: message, metadata })
}
