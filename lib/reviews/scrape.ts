import { withRetry, withTimeout } from '@/lib/retry'
import { cleanReviewText, countStars, dedupeReviews, isUsableReview, selectRepresentativeReviews } from './select'
import type { ScrapedReview, ScrapeSnapshot } from './types'

const PAGE_SIZE       = 150 // Google Play never returns more per page, whatever is asked.
const MAX_PAGES       = 12
const USABLE_WANTED   = 400
const PAGE_TIMEOUT_MS = 25_000
const COUNTRY         = 'in'
const LANG            = 'en'

export type ScrapeErrorCode = 'app_not_found' | 'no_reviews_found' | 'scraper_timeout' | 'rate_limited' | 'scraper_internal_error'

export class ScrapeError extends Error {
  readonly code: ScrapeErrorCode
  readonly retryable: boolean

  constructor(code: ScrapeErrorCode, message: string, retryable: boolean) {
    super(message)
    this.name = 'ScrapeError'
    this.code = code
    this.retryable = retryable
  }
}

type Page = { data: any[]; nextPaginationToken?: string | null }
export type FetchPage = (appId: string, token?: string | null) => Promise<Page>

const fetchPlayPage: FetchPage = async (appId, token) => {
  const gplay = (await import('google-play-scraper')).default as any
  return gplay.reviews({
    appId, country: COUNTRY, lang: LANG, sort: gplay.sort.NEWEST,
    num: PAGE_SIZE, paginate: true, ...(token ? { nextPaginationToken: token } : {}),
  })
}

function toReview(raw: any): ScrapedReview {
  const date = raw.date ? new Date(raw.date) : null
  return {
    playId:   String(raw.id ?? ''),
    text:     cleanReviewText(raw.text),
    rating:   typeof raw.score === 'number' ? raw.score : null,
    date:     date && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
    thumbsUp: Number(raw.thumbsUp) || 0,
  }
}

function toScrapeError(error: unknown, appId: string): ScrapeError {
  const message = error instanceof Error ? error.message : String(error)
  if (/timed out|ETIMEDOUT/i.test(message)) return new ScrapeError('scraper_timeout', `Google Play did not respond in time for ${appId}.`, true)
  if (/429|too many|503/i.test(message))    return new ScrapeError('rate_limited', 'Google Play is limiting requests right now.', true)
  if (/404|not found/i.test(message))       return new ScrapeError('app_not_found', `${appId} is not on Google Play in India.`, false)
  return new ScrapeError('scraper_internal_error', `Google Play returned an error for ${appId}: ${message.slice(0, 200)}`, true)
}

export async function scrapeReviews(
  appId: string,
  { fetchPage = fetchPlayPage, retryDelayMs = 1500 }: { fetchPage?: FetchPage; retryDelayMs?: number } = {},
): Promise<{ reviews: ScrapedReview[]; snapshot: ScrapeSnapshot }> {
  let all: ScrapedReview[] = []
  let usable: ScrapedReview[] = []
  let token: string | null | undefined

  for (let page = 0; page < MAX_PAGES; page++) {
    let result: Page
    try {
      result = await withRetry(
        () => withTimeout(fetchPage(appId, token), PAGE_TIMEOUT_MS, `reviews(${appId})`),
        { attempts: 3, baseDelayMs: retryDelayMs, shouldRetry: e => toScrapeError(e, appId).retryable },
      )
    } catch (error) {
      // A later page failing is fine: analyse what we already have.
      if (usable.length > 0) break
      throw toScrapeError(error, appId)
    }
    all    = [...all, ...(result.data ?? []).map(toReview)]
    usable = dedupeReviews(all.filter(r => isUsableReview(r.text)))
    token  = result.nextPaginationToken
    if (usable.length >= USABLE_WANTED || !token || !result.data?.length) break
  }

  if (usable.length === 0) {
    throw new ScrapeError('no_reviews_found', `Google Play returned no readable reviews for ${appId}.`, false)
  }

  const stars   = countStars(all)
  const reviews = selectRepresentativeReviews(usable, stars)
  const dates   = all.map(r => r.date).filter((d): d is string => !!d).sort()
  return {
    reviews,
    snapshot: {
      fetched: all.length, usable: usable.length, analysed: reviews.length, stars,
      oldestDate: dates[0] ?? null, newestDate: dates[dates.length - 1] ?? null,
    },
  }
}
