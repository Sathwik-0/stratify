import { withRetry, withTimeout } from '@/lib/retry'
import { pickBestMatch } from '@/lib/search-match'

const SEARCH_TIMEOUT_MS = 15_000
const SEARCH_RESULTS    = 10

export interface AppInfo { appId: string; title: string; category: string | null }

/** Returns null when nothing on Google Play resembles the name. Throws if Play itself fails. */
export async function searchApp(companyName: string): Promise<AppInfo | null> {
  const gplay = (await import('google-play-scraper')).default as any
  const results = await withRetry<any[]>(() => withTimeout(
    gplay.search({ term: companyName, num: SEARCH_RESULTS, country: 'in', lang: 'en' }),
    SEARCH_TIMEOUT_MS, `search(${companyName})`,
  ))
  const best = pickBestMatch(companyName, results ?? [])
  if (!best) return null

  const details = await withTimeout<any>(
    gplay.app({ appId: best.appId, country: 'in', lang: 'en' }), SEARCH_TIMEOUT_MS, `app(${best.appId})`,
  ).catch(() => null) // Category is a nice-to-have; the search result alone is enough.
  return { appId: best.appId, title: best.title, category: details?.genre ?? null }
}
