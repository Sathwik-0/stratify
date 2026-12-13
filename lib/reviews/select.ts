import type { ScrapedReview, StarCounts } from './types'

export const MIN_REVIEW_CHARS  = 15
export const MIN_REVIEW_WORDS  = 3
export const MAX_REVIEW_CHARS  = 400
// Enough for stable percentages while fitting Groq's free tier (8K tokens/min).
export const TARGET_REVIEWS    = 240
const HELPFUL_VOTE_CAP         = 20
const GOOD_LENGTH_CHARS        = 160

export function cleanReviewText(text: unknown): string {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

export function isUsableReview(text: string): boolean {
  return text.length >= MIN_REVIEW_CHARS && text.split(' ').length >= MIN_REVIEW_WORDS
}

export function dedupeReviews(reviews: ScrapedReview[]): ScrapedReview[] {
  const seen = new Set<string>()
  return reviews.filter(r => {
    const key = r.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function countStars(reviews: Array<{ rating: number | null }>): StarCounts {
  const counts: StarCounts = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }
  for (const { rating } of reviews) {
    const key = String(rating) as keyof StarCounts
    if (key in counts) counts[key]++
  }
  return counts
}

function usefulness(review: ScrapedReview): number {
  const detail  = Math.min(review.text.length, GOOD_LENGTH_CHARS) / GOOD_LENGTH_CHARS
  const helpful = Math.min(review.thumbsUp, HELPFUL_VOTE_CAP) / HELPFUL_VOTE_CAP
  return detail + helpful
}

/**
 * Happy users write short reviews and angry users write long ones, so taking "the longest N"
 * or filtering hard on length makes every app look hated. Each star rating therefore gets the
 * share of the sample it has among ALL fetched reviews, as far as usable text allows.
 */
export function selectRepresentativeReviews(
  usable: ScrapedReview[],
  starMix: StarCounts,
  target = TARGET_REVIEWS,
): ScrapedReview[] {
  if (usable.length <= target) return usable

  const total  = Object.values(starMix).reduce((a, b) => a + b, 0) || 1
  const ranked = [...usable].sort((a, b) => usefulness(b) - usefulness(a))
  const picked = new Set<ScrapedReview>()

  for (const [star, count] of Object.entries(starMix)) {
    const quota = Math.round((count / total) * target)
    ranked.filter(r => String(r.rating) === star).slice(0, quota).forEach(r => picked.add(r))
  }
  for (const review of ranked) {
    if (picked.size >= target) break
    picked.add(review)
  }
  return usable.filter(r => picked.has(r)).slice(0, target)
}
