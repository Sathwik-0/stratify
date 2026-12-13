// Checks the one thing that matters for trust: every section carries enough quotes, and every
// quote is the word-for-word text of a review we actually stored.
import { QUOTES_PER_SECTION } from '../intelligence/evidence'
import type { EvidenceRef } from '../intelligence/types'

const KEY_SECTIONS = [
  'money_engine', 'retention_architecture', 'moat_analysis',
  'demand_quality', 'failure_surface', 'strategic_opportunity',
]

export interface GroundingEvalResult {
  passed:            boolean
  score:             number // 0-100: share of sections fully backed by stored quotes
  unsupportedClaims: string[]
  metrics: {
    totalQuotes:      number
    distinctReviews:  number
    unsupportedCount: number
    quotesPerSection: Record<string, number>
  }
}

export function runGroundingEval(
  analysis: Record<string, unknown>,
  storedReviews: Map<string, string>,
): GroundingEvalResult {
  const unsupportedClaims: string[] = []
  const quotesPerSection: Record<string, number> = {}
  const distinct = new Set<string>()
  let backed = 0

  for (const key of KEY_SECTIONS) {
    const section = analysis[key] as { evidence_refs?: EvidenceRef[]; headline?: string } | undefined
    const refs    = section?.evidence_refs ?? []
    const genuine = refs.filter(r => r.reviewId && storedReviews.get(r.reviewId) === r.extractedClaim)
    genuine.forEach(r => distinct.add(r.reviewId as string))
    quotesPerSection[key] = genuine.length

    if (genuine.length < refs.length) unsupportedClaims.push(`[${key}] ${refs.length - genuine.length} quotes do not match a stored review`)
    if (genuine.length < QUOTES_PER_SECTION) unsupportedClaims.push(`[${key}] only ${genuine.length} real quotes`)
    if (genuine.length >= QUOTES_PER_SECTION && genuine.length === refs.length) backed++
  }

  return {
    passed: unsupportedClaims.length === 0,
    score:  Math.round((backed / KEY_SECTIONS.length) * 100),
    unsupportedClaims,
    metrics: {
      totalQuotes:      Object.values(quotesPerSection).reduce((a, b) => a + b, 0),
      distinctReviews:  distinct.size,
      unsupportedCount: unsupportedClaims.length,
      quotesPerSection,
    },
  }
}
