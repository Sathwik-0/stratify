// Models paraphrase enums ("High", "conditional_no", "engagement_vs_retention"). Map the wording onto our
// vocabulary before Zod sees it, so one odd word never throws away a whole report.
type Synonyms = Record<string, string[]>

export const LEVEL: Synonyms = {
  low: ['minor', 'minimal'], medium: ['moderate', 'mid', 'average'], high: ['major', 'significant', 'severe', 'strong'],
}
export const RISK: Synonyms = {
  low: ['minor', 'minimal'], medium: ['moderate', 'mid'], critical: ['existential', 'extreme'], high: ['major', 'severe', 'significant'],
}
export const SEVERITY: Synonyms = {
  minor: ['low', 'small'], thesis_breaking: ['critical', 'fatal', 'breaking'], major: ['high', 'medium', 'moderate', 'significant'],
}
export const RECOMMENDATION: Synonyms = {
  // Refusals are checked first, so "do not invest" can never match "invest".
  pass:            ['no', 'not', 'dont', 'strong_no', 'reject', 'avoid', 'decline'],
  strong_yes:      ['yes', 'strong_buy', 'buy', 'invest', 'strong'],
  conditional_yes: ['conditional', 'lean_yes', 'cautious_yes'],
  watchlist:       ['conditional_no', 'lean_no', 'maybe', 'hold', 'watch', 'neutral', 'wait', 'not_yet'],
}
export const CONTRADICTION: Synonyms = {
  pricing_vs_retention: ['price_vs_retention', 'discount_vs_loyalty', 'pricing_vs_loyalty', 'pricing_vs_satisfaction'],
  hype_vs_usage:        ['engagement_vs_retention', 'marketing_vs_usage', 'rating_vs_usage'],
  quality_vs_churn:     ['satisfaction_vs_churn', 'service_vs_retention', 'trust_vs_retention', 'support_vs_retention', 'quality_vs_retention'],
  moat_vs_competition:  ['competition_vs_moat', 'loyalty_vs_competition', 'brand_vs_competition'],
  growth_vs_sentiment:  ['sentiment_vs_growth', 'scale_vs_satisfaction', 'praise_vs_complaint'],
}
export const UNKNOWN_TYPE: Synonyms = {
  financials_missing:          ['financial', 'revenue', 'profit', 'unit_economics', 'margin'],
  retention_unclear:           ['retention', 'churn', 'cohort'],
  enterprise_presence_unknown: ['enterprise', 'b2b', 'merchant'],
  pricing_data_missing:        ['pricing', 'price', 'fee'],
  competitive_set_unclear:     ['compet', 'rival'],
  market_data_missing:         ['market', 'data_missing', 'unknown'],
}

const toKey = (value: unknown) => String(value ?? '').toLowerCase().trim().replace(/[\s-]+/g, '_')

export type UnmappedLogger = (field: string, value: string) => void

/** Exact match, then synonym, then a word inside the phrase ("fairly high"), then the default. */
export function mapEnum(value: unknown, synonyms: Synonyms, fallback: string, field = '', onUnmapped?: UnmappedLogger): string {
  const key = toKey(value)
  if (key in synonyms) return key
  const entries = Object.entries(synonyms)
  const exact = entries.find(([, words]) => words.includes(key))
  if (exact) return exact[0]
  const inside = entries.find(([name, words]) =>
    key.includes(name) || words.some(w => w.length > 3 && key.includes(w)) || key.split('_').some(part => words.includes(part)))
  if (inside) return inside[0]
  if (key) onUnmapped?.(field, String(value))
  return fallback
}

/** Accepts 7, "7", "7/10", "72%". Returns null if there is no number at all. */
export function toNumber(value: unknown, min: number, max: number): number | null {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? '').replace(/[^\d.\-/]/g, ''))
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : null
}

export function toText(value: unknown): string {
  if (Array.isArray(value)) return value.map(toText).filter(Boolean).join('; ')
  if (value && typeof value === 'object') return ''
  return String(value ?? '').trim()
}

export function toTextList(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : []
  return list.map(item => item && typeof item === 'object' ? toText(Object.values(item).map(toText)) : toText(item)).filter(Boolean)
}

/** Removes stray "(R12, T3)" citations from prose; the quotes themselves are attached separately. */
export function stripIds(text: string): string {
  return text
    .replace(/\s*[([]\s*[RT]\d+(?:\s*(?:,|;|and|&|-)\s*[RT]\d+)*\s*[)\]]/g, '')
    .replace(/\b[RT]\d+\b(?:\s*(?:,|and)\s*[RT]\d+\b)*/g, '')
    .replace(/\(\s+/g, '(').replace(/\(\)/g, '').replace(/\s+([.,;:)])/g, '$1').replace(/\s{2,}/g, ' ').trim()
}
