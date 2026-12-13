/** Groq's free tier allows about 12 reports per rolling 24 hours. See claim_next_report in the database. */
export const TOTAL_CAP   = 12
export const LIBRARY_CAP = 9

const DAY_MS        = 24 * 60 * 60_000
const REPORT_MS     = 3 * 60_000
const MINUTE_MS     = 60_000
const MINUTES_IN_HOUR = 60

interface EstimateInput {
  now:        number
  /** When the reports started in the last 24 hours began. */
  startedAt:  number[]
  /** Visitor reports waiting in front of this one, including any being written now. */
  ahead:      number
  notBefore?: number
  totalCap?:  number
}

/** How long until a visitor's report is ready. Each start frees its slot 24 hours later. */
export function estimateWaitMs({ now, startedAt, ahead, notBefore = 0, totalCap = TOTAL_CAP }: EstimateInput): number {
  const starts = startedAt.filter(t => t > now - DAY_MS).sort((a, b) => a - b)
  const over   = starts.length + ahead + 1 - totalCap
  // The first slot to free up belongs to the oldest start. Past that list, count in whole days.
  const slotAt = over <= 0 ? now
    : over <= starts.length ? starts[over - 1] + DAY_MS
    : now + Math.ceil(over / totalCap) * DAY_MS
  return Math.max(slotAt - now, notBefore - now, ahead * REPORT_MS) + REPORT_MS
}

export function describeWait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE_MS))
  if (minutes < MINUTES_IN_HOUR) return `about ${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.ceil(minutes / MINUTES_IN_HOUR)
  return `about ${hours} hour${hours === 1 ? '' : 's'}`
}
