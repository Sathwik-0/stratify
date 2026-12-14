import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { Labels, Theme } from '@/lib/intelligence/evidence'
import type { TelemetryEvent } from '@/lib/intelligence'
import type { CallUsage, QuoteCheck } from '@/lib/groq'
import type { Draft, DraftOpening, Moment, ProvenClaim } from '@/lib/founder/types'
import type { ScrapeSnapshot, StoredReview } from '@/lib/reviews/types'

export const JOB_PIPELINE  = 'v6-founder'
/** Saved reports whose themes are counted the same way, so they can be compared fairly. */
export const COMPARABLE_VERSIONS = ['v5-grounded', JOB_PIPELINE]
export const ACTIVE_STATUSES = ['pending', 'scraping', 'scraped', 'classifying', 'analyzing']
/** Jobs can wait hours for AI quota and resume. One older than this is badly wrong. */
export const JOB_MAX_AGE_MS = 48 * 60 * 60_000
const LEASE_MS = 120_000

export interface Lease { id: string; until: number }

/** Everything needed to resume a job in a fresh serverless invocation. Lives in jobs.metadata. */
export interface JobState {
  correlationId: string
  pipeline:      typeof JOB_PIPELINE
  lease?:        Lease
  /** Do not resume before this time (waiting for AI quota to refill). */
  notBefore?:    number
  /** Stopped because the daily AI quota ran out. The queue restarts it. */
  quotaPaused?:  boolean
  source?:       string
  reviews?:      StoredReview[]
  snapshot?:     ScrapeSnapshot
  themes?:       Theme[]
  labels?:       Labels
  quoteCheck?:   QuoteCheck
  moments?:      Moment[]
  /** How many of the reviews worth a close read are done. */
  momentsRead?:  number
  draft?:        Draft
  proven?:       ProvenClaim[]
  claimsChecked?: number
  openings?:     DraftOpening[]
  usage:         CallUsage[]
  events:        TelemetryEvent[]
}

export interface JobRow {
  id:            string
  status:        string
  created_at:    string
  current_step:  string | null
  progress_percent: number | null
  review_count:  number | null
  error_message: string | null
  metadata:      JobState & Record<string, any>
  companies:     { id: string; slug: string; name: string; category: string | null; app_id_android: string | null }
}

export const newJobState = (correlationId: string, source?: string): JobState =>
  ({ correlationId, source, pipeline: JOB_PIPELINE, usage: [], events: [] })

export async function loadJob(jobId: string): Promise<JobRow | null> {
  const { data, error } = await supabaseAdmin.from('jobs').select('*, companies(*)').eq('id', jobId).maybeSingle()
  if (error) throw new Error(`Could not load job: ${error.message}`)
  return data as JobRow | null
}

export function isRunnable(job: JobRow, now = Date.now()): boolean {
  const { lease, notBefore } = job.metadata ?? {}
  return (!lease || lease.until < now) && (!notBefore || notBefore <= now)
}

/**
 * Several polls can arrive at once. Only the one whose conditional update matches the lease it
 * read gets to run; the others see zero rows updated and back off.
 */
export async function claimJob(job: JobRow): Promise<JobState | null> {
  const previous = job.metadata?.lease?.id
  const state: JobState = { ...job.metadata, notBefore: undefined, quotaPaused: undefined, lease: { id: randomUUID(), until: Date.now() + LEASE_MS } }
  const query = supabaseAdmin.from('jobs').update({ metadata: state }).eq('id', job.id).in('status', ACTIVE_STATUSES)
  const { data, error } = await (previous
    ? query.eq('metadata->lease->>id', previous)
    : query.is('metadata->lease', null)).select('id')
  if (error) throw new Error(`Could not claim job: ${error.message}`)
  return data?.length ? state : null
}

export class LeaseLostError extends Error {
  constructor() { super('Another worker took over this job'); this.name = 'LeaseLostError' }
}

/** Writes progress. Fails if the lease was lost, so a stale worker can never overwrite a newer one. */
export async function saveJob(
  jobId: string, state: JobState, columns: Record<string, unknown> = {}, { release = false } = {},
): Promise<JobState> {
  const leaseId = state.lease?.id
  if (!leaseId) throw new LeaseLostError()
  const { lease: _lease, ...rest } = state
  const next: JobState = release ? rest : { ...state, lease: { id: leaseId, until: Date.now() + LEASE_MS } }
  const { data, error } = await supabaseAdmin.from('jobs')
    .update({ ...columns, metadata: next }).eq('id', jobId).eq('metadata->lease->>id', leaseId).select('id')
  if (error) throw new Error(`Could not save job: ${error.message}`)
  if (!data?.length) throw new LeaseLostError()
  return next
}
