import type { StarCounts } from '@/lib/reviews/types'

export interface Quote {
  reviewId: string
  text:     string
  rating:   number | null
  date:     string | null
}

export interface ReportTheme {
  name:    string
  count:   number
  /** Null when the reviews did not prove the sentence the AI wrote. The count and quotes still stand. */
  finding: string | null
  quotes:  Quote[]
}

export interface ReportFix {
  theme:  string
  count:  number
  action: string
  why:    string
  check:  string
  quotes: Quote[]
}

export interface ReportOpening {
  situation: string
  /** Null when the ad line promised too much. */
  line:      string | null
  quotes:    Quote[]
}

/** Stored in xray_results.founder_report. Every count is made by code, never by the AI. */
export interface FounderReport {
  version:    1
  verdict:    string
  sample:     { read: number; fetched: number; stars: StarCounts; oldestDate: string | null; newestDate: string | null }
  fixes:      ReportFix[]
  praise:     ReportTheme[]
  complaints: ReportTheme[]
  staying:    { count: number; isEnough: boolean; quotes: Quote[] }
  leaving:    { count: number; quotes: Quote[] }
  rivals:     { people: number; apps: Array<{ name: string; better: number; worse: number }>; quotes: Quote[] }
  openings:   ReportOpening[]
  unknowns:   string[]
}

export type MomentType = 'leaving' | 'returning' | 'prefers_rival' | 'prefers_this'

/** Something one reviewer said about themselves, with the words that prove it. */
export interface Moment {
  n:      number
  type:   MomentType
  rivals: string[]
  words:  string
}

export interface Claim { id: string; topic: string; text: string; cites: number[] }

/** A claim whose proof was found, word for word, in the reviews. */
export interface ProvenClaim { id: string; text: string; proof: number[] }

export interface DraftFix { themeId: string; action: string; check: string }

export interface Draft { claims: Claim[]; fixes: DraftFix[]; unknowns: string[] }

export interface DraftOpening { situation: string; line: string | null; proof: number[] }
