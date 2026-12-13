import type { StoredReview } from '@/lib/reviews/types'
import type { EvidenceRef } from './types'

export const QUOTES_PER_SECTION = 5
export const MAX_QUOTES_PER_SECTION = 6
const CANDIDATES_PER_THEME = 9
const MIN_THEME_REVIEWS    = 3
const IDEAL_QUOTE_CHARS    = 140
const PROMPT_QUOTE_CHARS   = 170

export type SignalType = 'retention' | 'churn' | 'pricing' | 'trust' | 'competitor' | 'strategic'
export type ThemeKind  = 'praise' | 'complaint'

export interface Theme {
  id:          string // T1, T2, ...
  name:        string
  kind:        ThemeKind
  definition:  string
  signal_type: SignalType
}

/** Review number (index in the sample) -> theme ids. */
export type Labels = Record<number, string[]>

export interface ThemeStats extends Theme {
  reviewNumbers: number[]
  count:         number
  percentage:    number
  avgRating:     number | null
}

/** Review numbers offered to the model as quotes, per theme id. */
export type Candidates = Record<string, number[]>

const reviewTag = (n: number) => `R${n}`
const parseReviewTag = (value: unknown) => {
  const match = String(value ?? '').match(/R?(\d+)/i)
  return match ? Number(match[1]) : null
}
const share = (part: number, total: number) => total ? Math.round((part / total) * 1000) / 10 : 0

/** Counts come from tagged reviews, never from a number the model wrote. */
export function computeThemeStats(themes: Theme[], labels: Labels, reviews: StoredReview[]): ThemeStats[] {
  const numbers = Object.keys(labels).map(Number)
  return themes
    .map(theme => {
      const reviewNumbers = numbers.filter(n => labels[n].includes(theme.id))
      const ratings = reviewNumbers.map(n => reviews[n]?.rating).filter((r): r is number => typeof r === 'number')
      return {
        ...theme,
        reviewNumbers,
        count:      reviewNumbers.length,
        percentage: share(reviewNumbers.length, numbers.length),
        avgRating:  ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      }
    })
    .filter(t => t.count >= MIN_THEME_REVIEWS)
    .sort((a, b) => b.count - a.count)
}

function quoteScore(theme: ThemeStats, review: StoredReview, themeCount: number): number {
  const length  = Math.max(0, 1 - Math.abs(review.text.length - IDEAL_QUOTE_CHARS) / (IDEAL_QUOTE_CHARS * 2))
  const focus   = 1 / Math.max(themeCount, 1)
  const helpful = Math.min(review.thumbsUp, 10) / 10
  const rating  = review.rating ?? 3
  const agrees  = theme.kind === 'praise' ? rating >= 4 : rating <= 3
  return length + focus + helpful + (agrees ? 1 : 0)
}

/** Best reviews per theme. Each review is offered under one theme only, to keep quotes varied. */
export function pickCandidates(stats: ThemeStats[], labels: Labels, reviews: StoredReview[]): Candidates {
  const used = new Set<number>()
  const result: Candidates = {}
  // Rare themes choose first; common ones have plenty left.
  for (const theme of [...stats].sort((a, b) => a.count - b.count)) {
    const best = theme.reviewNumbers
      .filter(n => !used.has(n) && reviews[n])
      .sort((a, b) => quoteScore(theme, reviews[b], labels[b].length) - quoteScore(theme, reviews[a], labels[a].length))
      .slice(0, CANDIDATES_PER_THEME)
    best.forEach(n => used.add(n))
    result[theme.id] = best
  }
  return result
}

export function formatEvidence(stats: ThemeStats[], candidates: Candidates, reviews: StoredReview[]): string {
  return stats.map(t => {
    const quotes = candidates[t.id].map(n =>
      `  ${reviewTag(n)} (${reviews[n].rating ?? '?'}★) ${reviews[n].text.slice(0, PROMPT_QUOTE_CHARS)}`)
    const title = `${t.id} [${t.kind}] ${t.name}: ${t.count} reviews, ${t.percentage}%, avg ${t.avgRating ?? '?'}★. ${t.definition}`
    return [title, ...quotes].join('\n')
  }).join('\n')
}

export interface EvidenceContext {
  stats:      ThemeStats[]
  candidates: Candidates
  labels:     Labels
  reviews:    StoredReview[]
}

export interface GroundedEvidence {
  refs:            EvidenceRef[]
  /** Review numbers behind refs. */
  numbers:         number[]
  themes:          ThemeStats[]
  evidencePercent: number
  summary:         string
  /** Cited ids that do not exist. */
  rejected:        number
}

const asList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value ? String(value).split(/[,\s]+/) : []

/** The section's own citations first, then its themes' best quotes. Reviews no other section has used win. */
function chooseQuotes(cited: number[], themes: ThemeStats[], candidates: Candidates, used: ReadonlySet<number>): number[] {
  const extras = Array.from({ length: CANDIDATES_PER_THEME }, (_, i) => themes.map(t => candidates[t.id]?.[i]))
    .flat().filter((n): n is number => n !== undefined)
  const isFresh  = (n: number) => !used.has(n)
  const fresh    = [...new Set([...cited.filter(isFresh).slice(0, MAX_QUOTES_PER_SECTION), ...extras.filter(isFresh)])]
  const repeated = [...new Set([...cited, ...extras])].filter(n => used.has(n))
  const wanted   = Math.max(QUOTES_PER_SECTION, Math.min(cited.filter(isFresh).length, MAX_QUOTES_PER_SECTION))
  return [...fresh, ...repeated].slice(0, wanted)
}

/**
 * Turns the ids a section cited into word-for-word stored reviews. Unknown ids are dropped.
 * If the model cited too few, the gap is filled only from the themes that section itself relies on.
 */
export function groundSection(
  section: { theme_ids?: unknown; quote_ids?: unknown },
  { stats, candidates, labels, reviews }: EvidenceContext,
  used: ReadonlySet<number> = new Set(),
): GroundedEvidence {
  const byId     = new Map(stats.map(t => [t.id, t]))
  // Only quotes we offered (and checked) may be cited.
  const offered  = new Set(Object.values(candidates).flat())
  const isKnown  = (n: number | null): n is number => n !== null && offered.has(n)
  const citedRaw = asList(section.quote_ids).map(parseReviewTag)
  const cited    = [...new Set(citedRaw.filter(isKnown))]

  const named  = asList(section.theme_ids).map(t => byId.get(String(t).toUpperCase().trim())).filter((t): t is ThemeStats => !!t)
  const themes = named.length ? [...new Set(named)] : stats.filter(t => cited.some(n => labels[n].includes(t.id)))

  const numbers = chooseQuotes(cited, themes, candidates, used)
  const refs = numbers.map((n): EvidenceRef => {
    const review = reviews[n]
    return {
      evidenceId:     `review_${review.id}`,
      reviewId:       review.id,
      sourceType:     'play_store',
      sourceName:     'Google Play Reviews',
      confidence:     1, // It is the review itself, not an inference.
      extractedClaim: review.text,
      rating:         review.rating,
      theme:          (themes.find(t => labels[n].includes(t.id)) ?? byId.get(labels[n][0]))?.name,
      timestamp:      review.date ?? undefined,
    }
  })

  return {
    refs,
    numbers,
    themes,
    rejected:        citedRaw.filter(n => !isKnown(n)).length,
    evidencePercent: share(new Set(themes.flatMap(t => t.reviewNumbers)).size, Object.keys(labels).length),
    summary:         themes.slice(0, 3).map(t => `${t.name} (${t.percentage}%)`).join(', '),
  }
}
