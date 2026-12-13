// The model sometimes invents figures ("63% of complaints", "retention rises 20%"). The only
// percentages a report may state are the theme shares we counted, or ones a reviewer wrote.

const NUMBER   = String.raw`\d+(?:[.,]\d+)?`
const RANGE    = String.raw`${NUMBER}(?:\s?%)?(?:\s?(?:-|–|—|‑|to)\s?${NUMBER})?`
const LEAD_IN  = String.raw`(?:(?:by|about|around|over|under|nearly|almost|roughly|approximately|up to|at least|more than|less than|below|above|from|to|~|≈|>|<|≥|≤|\+)\s?)*`
const PERCENT  = new RegExp(String.raw`${LEAD_IN}(${RANGE})\s?(?:%|percent\b|per cent\b|percentage points?\b)(?:\s+of(?:\s+all)?(?:\s+the)?(?=\s))?`, 'gi')
const MULTIPLE = new RegExp(String.raw`${LEAD_IN}\b${NUMBER}\s?[x×](?![\w])`, 'gi')

// Shares are counted over all reviews, so "17.5% of complaints" or "of users" states the wrong base.
const WRONG_BASE = /(\d\s?%) of (?:all |the |its |their )*(?:(?:negative|1[- ‑]star|one[- ‑]star) (?:reviews|feedback)|complaints|users|customers|complainers|issues|feedback)\b/gi

const numbersIn = (text: string) => (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => Number(n.replace(',', '.')))

/** Percentages a report about these themes and reviews may mention. */
export function allowedPercents(themeShares: number[], reviewTexts: string[]): Set<number> {
  const fromReviews = reviewTexts.flatMap(text => [...text.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].map(m => Number(m[1])))
  return new Set([...themeShares.flatMap(n => [n, Math.round(n)]), ...fromReviews])
}

/** Removes figures we cannot back up and leaves the rest of the sentence intact. */
export function stripInventedNumbers(text: string, allowed: Set<number>, onStrip: (found: string) => void = () => {}): string {
  const strip = (match: string) => { onStrip(match.trim()); return '' }
  const isUnsupported = (part: string) =>
    [...part.matchAll(PERCENT)].some(m => !numbersIn(m[1]).every(n => allowed.has(n)))
  const cleaned = text
    // An aside like "(≈30% combined)" makes no sense without its figure, so it goes as a whole.
    .replace(/\s*\([^()]*\)/g, aside => isUnsupported(aside) ? strip(aside) : aside)
    .replace(PERCENT, (match, figures: string) => numbersIn(figures).every(n => allowed.has(n)) ? match : strip(match))
    .replace(MULTIPLE, strip)
    .replace(WRONG_BASE, '$1 of reviews')
  if (cleaned === text) return text
  const tidy = cleaned
    .replace(/\(\s*[,;]?\s*\)/g, '').replace(/\(\s+/g, '(')
    .replace(/\s{2,}/g, ' ').replace(/\s+([.,;:)])/g, '$1').trim()
  return tidy.charAt(0).toUpperCase() + tidy.slice(1)
}

/** Applies a text cleaner to every string inside a model's answer. */
export function mapStrings<T>(value: T, clean: (text: string) => string): T {
  if (typeof value === 'string') return clean(value) as T
  if (Array.isArray(value)) return value.map(item => mapStrings(item, clean)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, clean)])) as T
  }
  return value
}
