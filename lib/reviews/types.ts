export interface ScrapedReview {
  /** Google Play's own review id. */
  playId:   string
  text:     string
  rating:   number | null
  date:     string | null
  thumbsUp: number
}

/** A review that is stored in raw_data, so quotes can point at a real row. */
export interface StoredReview extends ScrapedReview {
  id: string
}

export type StarCounts = Record<'1' | '2' | '3' | '4' | '5', number>

export interface ScrapeSnapshot {
  fetched:    number
  usable:     number
  analysed:   number
  stars:      StarCounts
  oldestDate: string | null
  newestDate: string | null
}
