export const runtime = 'nodejs'
export const maxDuration = 300

import { after, type NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { generateCorrelationId } from '@/lib/correlation'
import { getXrayFreshness, type RefreshPolicy } from '@/lib/xray-cache'
import { runJob } from '@/lib/pipeline/run'
import { ACTIVE_STATUSES, JOB_MAX_AGE_MS, JOB_PIPELINE, newJobState } from '@/lib/pipeline/state'

export async function POST(req: NextRequest) {
  try {
    const { slug, forceRefresh = false, refreshPolicy = 'standard' } = await req.json().catch(() => ({}))
    if (typeof slug !== 'string' || !slug) return Response.json({ error: 'slug required' }, { status: 400 })

    const wantsForce = forceRefresh || refreshPolicy === 'force'
    if (wantsForce && !canForceRefresh(req)) {
      return Response.json({ error: 'Refreshing an existing report is not available.' }, { status: 403 })
    }
    const policy: RefreshPolicy = wantsForce ? 'force' : refreshPolicy === 'premium' ? 'premium' : 'standard'

    const { data: company, error: companyError } = await supabaseAdmin
      .from('companies').select('id').eq('slug', slug).maybeSingle()
    if (companyError) throw new Error(companyError.message)
    if (!company) return Response.json({ error: 'Company not found' }, { status: 404 })

    // Saved reports open instantly and never use up rate-limit quota.
    const { data: cached, error: cacheError } = await supabaseAdmin
      .from('xray_results').select('id, created_at, generated_at').eq('company_id', company.id).maybeSingle()
    if (cacheError) throw new Error(cacheError.message)
    if (cached && !wantsForce) {
      const freshness = getXrayFreshness(cached, policy)
      return Response.json({ jobId: null, cached: true, slug, analyzedAt: freshness.analyzedAt, freshness })
    }

    const running = await findRunningJob(company.id)
    if (running) return Response.json({ jobId: running, cached: false, slug })

    const { allowed, limit } = await checkRateLimit(req, '/api/xray/start')
    if (!allowed) return rateLimitResponse(limit)

    const { data: job, error: jobError } = await supabaseAdmin.from('jobs').insert({
      company_id: company.id, status: 'scraping', current_step: 'Collecting Google Play reviews', progress_percent: 5,
      timeout_at: new Date(Date.now() + JOB_MAX_AGE_MS).toISOString(),
      metadata:   newJobState(generateCorrelationId(slug)),
    }).select('id').single()
    if (jobError) throw new Error(`Failed to create job: ${jobError.message}`)

    // Keeps working after the response is sent. If it runs out of time, polling resumes it.
    after(() => runJob(job.id))
    return Response.json({ jobId: job.id, cached: false, slug })
  } catch (error) {
    console.error('[start]', error)
    return Response.json({ error: 'Could not start the analysis. Please try again.' }, { status: 500 })
  }
}

async function findRunningJob(companyId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('jobs').select('id')
    .eq('company_id', companyId).in('status', ACTIVE_STATUSES).eq('metadata->>pipeline', JOB_PIPELINE)
    .gt('created_at', new Date(Date.now() - JOB_MAX_AGE_MS).toISOString())
    .order('created_at', { ascending: false }).limit(1)
  if (error) throw new Error(error.message)
  return data?.[0]?.id ?? null
}

/** A forced refresh spends AI quota and replaces a public report, so visitors cannot trigger it. */
function canForceRefresh(req: NextRequest): boolean {
  if (process.env.NODE_ENV === 'development') return true
  const secret = process.env.DEBUG_SECRET
  return Boolean(secret) && req.headers.get('authorization') === `Bearer ${secret}`
}
