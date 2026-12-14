interface ExploreCard { company_id: string }

/** A card promises an instant report, so only companies with a saved report may have one. */
export function cardsWithReports<T extends ExploreCard>(cards: T[], reportCompanyIds: string[]): T[] {
  const saved = new Set(reportCompanyIds)
  return cards.filter(card => saved.has(card.company_id))
}

/** Puts companies whose report is ready to read first, keeping the order within each group. */
export function readyFirst<T extends { slug: string }>(companies: T[], isReady: (slug: string) => boolean): T[] {
  return [...companies.filter(c => isReady(c.slug)), ...companies.filter(c => !isReady(c.slug))]
}
