export const runtime = 'nodejs'

import { type NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { searchApp } from '@/lib/scraper'
import { getXrayFreshness } from '@/lib/xray-cache'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

const MAX_NAME_CHARS = 80

export async function POST(req: NextRequest) {
  try {
    const { companyName } = await req.json().catch(() => ({}))
    const name = typeof companyName === 'string' ? companyName.trim().slice(0, MAX_NAME_CHARS) : ''
    if (!name) return Response.json({ error: 'Company name required' }, { status: 400 })

    const slug = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
    const existing = slug ? await findCompany('slug', slug) : null
    if (existing) return Response.json(await describeExisting(existing))

    const { allowed, limit } = await checkRateLimit(req, '/api/xray/search')
    if (!allowed) return rateLimitResponse(limit)

    let app
    try {
      app = await searchApp(name)
    } catch (error) {
      console.error('[search] Google Play:', error)
      return Response.json({ error: 'Google Play is not responding. Please try again in a minute.' }, { status: 502 })
    }
    if (!app) {
      return Response.json({
        found: false, isNew: false,
        error: `Could not find "${name}" on Google Play. Try the exact app name.`,
      }, { status: 404 })
    }

    // "big basket" and "bigbasket" are the same app: reuse it rather than adding a twin.
    const sameApp = await findCompany('app_id_android', app.appId)
    if (sameApp) return Response.json(await describeExisting(sameApp))

    const { data: company, error } = await supabaseAdmin.from('companies').insert({
      slug: slug || app.appId.replace(/\./g, '-').toLowerCase(), name: app.title, category: app.category ?? 'Consumer App',
      app_id_android: app.appId, description: `${app.title} - added via user search`, is_custom: true,
    }).select().single()
    if (error) throw new Error(error.message)
    return Response.json({ found: true, company, isNew: true })
  } catch (error) {
    console.error('[search]', error)
    return Response.json({ error: 'Search failed' }, { status: 500 })
  }
}

async function findCompany(column: 'slug' | 'app_id_android', value: string) {
  const { data, error } = await supabaseAdmin.from('companies').select('*').eq(column, value).limit(1)
  if (error) throw new Error(error.message)
  return data?.[0] ?? null
}

async function describeExisting(company: { id: string }) {
  const { data: cached } = await supabaseAdmin
    .from('xray_results').select('id, created_at, generated_at').eq('company_id', company.id).maybeSingle()
  const freshness = cached ? getXrayFreshness(cached) : null
  return { found: true, company, isNew: false, existingAnalysis: !!cached, analyzedAt: freshness?.analyzedAt ?? null, freshness }
}
