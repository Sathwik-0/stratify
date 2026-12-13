export const runtime = 'nodejs'
export const maxDuration = 300

import { after, type NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { advanceQueue, estimateEntryWait, type QueueEntry } from '@/lib/queue'
import { describeWait } from '@/lib/queue/estimate'

/** Tells a waiting visitor where their report is. Each check also nudges the queue along. */
export async function POST(req: NextRequest) {
  const { allowed, limit } = await checkRateLimit(req, '/api/xray/poll')
  if (!allowed) return rateLimitResponse(limit)
  try {
    const { slug } = await req.json().catch(() => ({}))
    if (typeof slug !== 'string' || !slug) return Response.json({ error: 'slug required' }, { status: 400 })

    const { data, error } = await supabaseAdmin.from('report_queue').select('*, companies!inner(slug)')
      .eq('companies.slug', slug).order('created_at', { ascending: false }).limit(1)
    if (error) throw new Error(error.message)
    const entry = data?.[0] as QueueEntry | undefined
    if (!entry) return Response.json({ error: 'Not in the queue' }, { status: 404 })

    if (entry.status === 'done')   return Response.json({ state: 'ready' })
    if (entry.status === 'failed') return Response.json({ state: 'failed', error: entry.last_error })
    if (entry.status === 'running') return Response.json({ state: 'running', jobId: entry.job_id })

    after(advanceQueue)
    const { ahead, waitMs } = await estimateEntryWait(entry)
    return Response.json({ state: 'queued', ahead, wait: describeWait(waitMs) })
  } catch (error) {
    console.error('[queue check]', error)
    return Response.json({ error: 'Could not check the queue. Retrying.' }, { status: 503 })
  }
}
