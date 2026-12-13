export const runtime = 'nodejs'
export const maxDuration = 300

import { after } from 'next/server'
import { hasAdminSecret } from '@/lib/admin-auth'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { advanceQueue } from '@/lib/queue'
import { LIBRARY_CAP, TOTAL_CAP } from '@/lib/queue/estimate'

const USAGE_DAYS = 14
const MAX_ROWS   = 200
const unauthorized = () => Response.json({ error: 'Unauthorized' }, { status: 401 })

/** Wakes the queue. Called hourly by .github/workflows/queue.yml. */
export async function POST(req: Request) {
  if (!hasAdminSecret(req)) return unauthorized()
  after(advanceQueue)
  return Response.json({ ok: true }, { status: 202 })
}

/** Status for the admin page. */
export async function GET(req: Request) {
  if (!hasAdminSecret(req)) return unauthorized()
  const since = new Date(Date.now() - USAGE_DAYS * 24 * 60 * 60_000).toISOString().slice(0, 10)
  const [queue, usage] = await Promise.all([
    supabaseAdmin.from('report_queue')
      .select('id, source, status, position, attempts, not_before, last_error, created_at, started_at, finished_at, companies(name, slug)')
      .order('created_at', { ascending: false }).limit(MAX_ROWS),
    supabaseAdmin.from('ai_usage_daily').select('*').gte('day', since).order('day', { ascending: false }),
  ])
  if (queue.error || usage.error) {
    console.error('[queue status]', queue.error ?? usage.error)
    return Response.json({ error: 'Could not read the queue.' }, { status: 500 })
  }
  return Response.json({ caps: { total: TOTAL_CAP, library: LIBRARY_CAP }, queue: queue.data, usage: usage.data })
}
