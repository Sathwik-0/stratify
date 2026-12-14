import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { compareCompanies, type ComparableApp } from '@/lib/groq'
import { COMPARABLE_VERSIONS } from '@/lib/pipeline/state'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { normalizeXrayResult } from '@/lib/xray-normalize'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const { slugA, slugB } = body as { slugA?: string; slugB?: string }

    if (!slugA || !slugB) {
      return Response.json({ error: 'Both slugs required' }, { status: 400 })
    }

    if (slugA === slugB) {
      return Response.json({ error: 'Cannot compare a company with itself' }, { status: 400 })
    }

    // Fetch both companies in parallel
    const [{ data: compA, error: errA }, { data: compB, error: errB }] = await Promise.all([
      supabaseAdmin.from('companies').select('*').eq('slug', slugA).single(),
      supabaseAdmin.from('companies').select('*').eq('slug', slugB).single(),
    ])

    if (errA || !compA) return Response.json({ error: `Company not found: ${slugA}` }, { status: 404 })
    if (errB || !compB) return Response.json({ error: `Company not found: ${slugB}` }, { status: 404 })

    // Check compare cache
    const { data: cached } = await supabaseAdmin
      .from('compare_cache')
      .select('*')
      .or(`and(company_a_id.eq.${compA.id},company_b_id.eq.${compB.id}),and(company_a_id.eq.${compB.id},company_b_id.eq.${compA.id})`)
      .gt('expires_at', new Date().toISOString())
      .single()

    if (cached) {
      return Response.json({ ...cached.result, source: 'cache' })
    }

    const { allowed, limit, bypassed, bypassReason } = await checkRateLimit(req, '/api/compare')
    if (!allowed) return rateLimitResponse(limit)

    // Fetch both X-Ray results in parallel
    const [{ data: xrayA }, { data: xrayB }] = await Promise.all([
      supabaseAdmin.from('xray_results').select('*').eq('company_id', compA.id).single(),
      supabaseAdmin.from('xray_results').select('*').eq('company_id', compB.id).single(),
    ])

    if (!xrayA || !xrayB) {
      return Response.json({
        error: 'One or both companies have not been analyzed yet',
        needsAnalysis: [
          !xrayA ? slugA : null,
          !xrayB ? slugB : null,
        ].filter(Boolean),
      }, { status: 422 })
    }

    // Reports made before quotes were linked to reviews cannot support an honest comparison.
    const outdated = [{ comp: compA, xray: xrayA }, { comp: compB, xray: xrayB }].filter(x => !COMPARABLE_VERSIONS.includes(x.xray.pipeline_version))
    if (outdated.length) {
      const names = outdated.map(x => x.comp.name).join(' and ')
      return Response.json({ error: `${names}: this report is from an older version and needs a refresh before it can be compared.` }, { status: 409 })
    }

    const { data: clusters, error: clusterError } = await supabaseAdmin.from('clusters')
      .select('company_id, cluster_name, percentage, summary').in('company_id', [compA.id, compB.id])
    if (clusterError) throw new Error(clusterError.message)
    const toComparable = (comp: any, xray: any): ComparableApp => ({
      name: comp.name, insight: xray.one_line_insight, reviewCount: xray.review_count,
      themes: (clusters ?? []).filter(c => c.company_id === comp.id)
        .map(c => ({ name: c.cluster_name, percentage: Number(c.percentage), summary: c.summary })),
    })

    const comparison = await compareCompanies(toComparable(compA, xrayA), toComparable(compB, xrayB))
    if (!comparison) {
      return Response.json({ error: 'We could not produce a reliable comparison this time. Please try again.' }, { status: 502 })
    }

    const result = {
      companyA:         { company: compA, xray: normalizeXrayResult(xrayA) },
      companyB:         { company: compB, xray: normalizeXrayResult(xrayB) },
      comparison,
      source:           'fresh',
      rateLimit:        { bypassed: !!bypassed, bypassReason },
    }

    // Cache for 3 days — fire-and-forget, don't block response
    supabaseAdmin.from('compare_cache').insert({
      company_a_id: compA.id,
      company_b_id: compB.id,
      result,
      expires_at: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    }).then(({ error: cacheErr }) => {
      if (cacheErr) console.error('[compare] Cache write failed:', cacheErr.message)
    })

    return Response.json(result)

  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error('[/api/compare] Unhandled error:', message)
    return Response.json(
      { error: 'Comparison failed. Please try again.' },
      { status: 500 }
    )
  }
}
