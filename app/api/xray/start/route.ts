export const runtime = 'nodejs'
export const maxDuration = 300

import { after, type NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { hasAdminSecret } from '@/lib/admin-auth'
import { getXrayFreshness, type RefreshPolicy } from '@/lib/xray-cache'
import { enqueue, findOpenEntry, nextJob, workOn } from '@/lib/queue'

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

    // Someone already asked for this app: join that report instead of paying for another.
    const open = await findOpenEntry(company.id)
    if (!open) {
      const { allowed, limit } = await checkRateLimit(req, '/api/xray/start')
      if (!allowed) return rateLimitResponse(limit)
    }
    const entry = await enqueue(company.id, wantsForce ? 'refresh' : 'visitor')
    if (entry.status === 'running' && entry.job_id) return Response.json({ jobId: entry.job_id, cached: false, slug })

    // Keeps working after the response is sent. If it runs out of time, polling resumes it.
    const next = await nextJob()
    if (next) after(() => workOn(next.jobId))
    if (next && next.companyId === company.id) return Response.json({ jobId: next.jobId, cached: false, slug })
    return Response.json({ jobId: null, queued: true, cached: false, slug })
  } catch (error) {
    console.error('[start]', error)
    return Response.json({ error: 'Could not start the analysis. Please try again.' }, { status: 500 })
  }
}

/** A forced refresh spends AI quota and replaces a public report, so visitors cannot trigger it. */
function canForceRefresh(req: NextRequest): boolean {
  if (process.env.NODE_ENV === 'development') return true
  return hasAdminSecret(req)
}
