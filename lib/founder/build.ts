import type { Candidates, ThemeStats } from '@/lib/intelligence/evidence'
import type { ScrapeSnapshot, StoredReview } from '@/lib/reviews/types'
import { summariseMoments } from './moments'
import { joinList, maskPrivate, midSentence } from './text'
import type { Draft, DraftOpening, FounderReport, Moment, ProvenClaim, Quote, ReportFix, ReportTheme } from './types'

export const MIN_THEME_REVIEWS   = 5
export const MIN_STAYING_REVIEWS = 10
const QUOTES_PER_THEME = 5
const MAX_PEOPLE_QUOTES = 8
const MAX_RIVALS = 6

/** A theme needs enough reviewers behind it, and quotes that passed the quote check. */
export function reportableThemes(counted: ThemeStats[], droppedThemes: string[]): ThemeStats[] {
  return counted.filter(t => t.count >= MIN_THEME_REVIEWS && !droppedThemes.includes(t.id))
}

export interface FounderInput {
  app:        string
  stats:      ThemeStats[]
  candidates: Candidates
  reviews:    StoredReview[]
  snapshot:   ScrapeSnapshot
  moments:    Moment[]
  draft:      Draft
  proven:     ProvenClaim[]
  openings:   DraftOpening[]
}

/** Built from theme names we counted, so the headline cannot say more than the data. */
export function buildVerdict(app: string, stats: ThemeStats[]): string {
  const name   = (t: ThemeStats) => midSentence(t.name)
  const liked  = stats.find(t => t.kind === 'praise')
  const wrongs = stats.filter(t => t.kind === 'complaint').slice(0, 3).map(name)
  const praise = liked ? `What people like most about ${app}: ${name(liked)}.` : `No single thing stands out as a reason people choose ${app}.`
  if (!wrongs.length) return praise
  return `${praise} ${wrongs.length > 1 ? 'The biggest complaints' : 'The biggest complaint'}: ${joinList(wrongs)}.`
}

export function buildFounderReport(input: FounderInput): FounderReport {
  const { app, stats, candidates, reviews, snapshot, draft, proven, openings } = input
  const claim   = (id: string) => proven.find(c => c.id === id)
  const toQuote = (n: number): Quote => {
    const { id, text, rating, date } = reviews[n]
    return { reviewId: id, text: maskPrivate(text), rating, date }
  }
  const toTheme = (t: ThemeStats): ReportTheme => {
    const finding = claim(`T:${t.id}`)
    const quotes  = [...new Set([...(finding?.proof ?? []), ...(candidates[t.id] ?? [])])].slice(0, QUOTES_PER_THEME)
    return { name: t.name, count: t.count, finding: finding?.text ?? null, quotes: quotes.map(toQuote) }
  }
  const fixes = draft.fixes.flatMap((fix): ReportFix[] => {
    const theme = stats.find(t => t.id === fix.themeId)
    const why   = claim(`F:${fix.themeId}`)
    return theme && why ? [{ theme: theme.name, count: theme.count, action: fix.action, why: why.text, check: fix.check, quotes: why.proof.map(toQuote) }] : []
  }).sort((a, b) => b.count - a.count)

  const moments  = summariseMoments(input.moments, reviews)
  const isEnough = moments.returning.length >= MIN_STAYING_REVIEWS
  const quoteAll = (numbers: number[]) => numbers.slice(0, MAX_PEOPLE_QUOTES).map(toQuote)

  return {
    version:    1,
    verdict:    buildVerdict(app, stats),
    sample:     { read: reviews.length, fetched: snapshot.fetched, stars: snapshot.stars, oldestDate: snapshot.oldestDate, newestDate: snapshot.newestDate },
    fixes,
    praise:     stats.filter(t => t.kind === 'praise').map(toTheme),
    complaints: stats.filter(t => t.kind === 'complaint').map(toTheme),
    staying:    { count: moments.returning.length, isEnough, quotes: isEnough ? quoteAll(moments.returning) : [] },
    leaving:    { count: moments.leaving.length, quotes: quoteAll(moments.leaving) },
    rivals: {
      people: moments.rivals.people.length,
      apps:   moments.rivals.apps.slice(0, MAX_RIVALS).map(a => ({ name: a.name, better: a.better.length, worse: a.worse.length })),
      quotes: quoteAll(moments.rivals.people),
    },
    openings: openings.map(o => ({ situation: o.situation, line: o.line, quotes: o.proof.map(toQuote) })),
    unknowns: draft.unknowns,
  }
}

export const quotesIn = (report: FounderReport): Quote[] => [
  ...[...report.fixes, ...report.praise, ...report.complaints, ...report.openings].flatMap(part => part.quotes),
  ...report.staying.quotes, ...report.leaving.quotes, ...report.rivals.quotes,
]

/** Last gate before saving: every quote is a stored review, and every theme has quotes behind it. */
export function findReportProblems(report: FounderReport, textById: Map<string, string>): string[] {
  const wrong  = quotesIn(report).filter(q => maskPrivate(textById.get(q.reviewId) ?? '') !== q.text)
  const empty  = [...report.praise, ...report.complaints].filter(t => !t.quotes.length)
  return [
    ...(wrong.length ? [`${wrong.length} quotes do not match their review`] : []),
    ...empty.map(t => `"${t.name}" has no quotes`),
    ...(report.complaints.length && !report.fixes.length ? ['no fix could be proven'] : []),
  ]
}
