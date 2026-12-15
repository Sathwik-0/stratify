import type { StoredReview } from '@/lib/reviews/types'
import { confirmRivals, rivalsIn } from './rivals'
import { positionOfWords } from './text'
import type { Moment, MomentType } from './types'

const LEAVING_HINT = /un-?install|delet(?:e|ed|ing)\b|\bstop|switch|\bnever\b|\bnot (?:going to |gonna )?use|won'?t|last (?:order|time)|moving to|instead|ignore|\bbye\b|boycott|\bquit/i
const STAYING_HINT = /\b(?:years?|months?|always|daily|every ?day|regular(?:ly)?|since|go-?to|addict|habit|many times|loyal|whenever|frequent|favou?rite)/i
const RIVAL_HINT   = /\bbetter than\b|\bother (?:\w+ )?apps?\b|\bcompared? to\b|\binstead of\b/i

// Statements too plain to need an AI, which it sometimes skips.
const CLEAR_EXIT = [
  /\btime to (?:un-?install|delete)\b[^.!?\n]*/i,
  /\bi(?:'m| am|'ve| have)? (?:just |already |now )?(?:un-?install(?:ed|ing)|delet(?:ed|ing) (?:the |this |your )?app)\b[^.!?\n]*/i,
  /\bi (?:have )?decided to (?:stop|quit|un-?install|delete)\b[^.!?\n]*/i,
  /^un-?installing\b[^.!?\n]*/i,
]
// "I may uninstall it" or "if this continues I will leave" is a warning, not someone leaving.
const ONLY_MAYBE = /\b(?:may|might|could|if|unless|otherwise|planning|plan to|consider(?:ing)?)\b/i
// "Please don't download this" tells others what to do; it does not say the writer left.
const ADVICE = /\b(?:please|pls|plz|everyone|guys)\b|^\s*(?:don'?t|do not|never)\s+(?:download|install|use|order|buy)\b/i
const CAME_BACK = /re-?install|install(?:ed|ing)? (?:it |the app )?again|came back|\bthinking (?:of|about)\b/i

const REPEAT_USE  = /\byears?\b|\bmonths?\b|\bdaily\b|\bevery ?day\b|\bmany times\b|\bregular(?:ly)?\b/i
const JUST_SUITED = /\b(?:for|in) (?:my |our |your )?(?:daily|every ?day)(?: \w+)? ?(?:use|needs?|life|uses|purpose)/i
const COMPARES    = /\bbetter\b|\bbest\b|\bthan\b/i

const HAPPY_RATING = 4
const TYPES: MomentType[] = ['leaving', 'returning', 'prefers_rival', 'prefers_this']

/** Reviews worth a close read. Reading all of them would double the cost of a report. */
export function momentPool(reviews: StoredReview[], app: string): number[] {
  return reviews.map((_, n) => n).filter(n => {
    const { text } = reviews[n]
    return LEAVING_HINT.test(text) || STAYING_HINT.test(text) || RIVAL_HINT.test(text) || rivalsIn(text, app).length > 0
  })
}

export function parseMoments(raw: Record<string, unknown>, asked: number[], reviews: StoredReview[], app: string): Moment[] {
  const allowed = new Set(asked)
  const items   = Array.isArray(raw.items) ? raw.items : []
  return items.flatMap((item: any): Moment[] => {
    const n    = Number(String(item?.id ?? '').replace(/\D/g, '') || NaN)
    const type = TYPES.find(t => t === item?.type)
    if (!type || !allowed.has(n) || positionOfWords(reviews[n]?.text, item.words) < 0) return []
    const words  = String(item.words).trim()
    const rivals = type.startsWith('prefers') ? confirmRivals(item.rival, reviews[n].text, app) : []
    if (type.startsWith('prefers') && !rivals.length) return []
    if (type === 'prefers_this' && !COMPARES.test(words)) return []
    if (type === 'returning' && (!REPEAT_USE.test(words) || JUST_SUITED.test(words))) return []
    if (type === 'leaving' && (ONLY_MAYBE.test(words) || ADVICE.test(words))) return []
    return [{ n, type, rivals, words }]
  })
}

export function clearExits(reviews: StoredReview[]): Moment[] {
  return reviews.flatMap(({ text }, n): Moment[] => {
    const words = CAME_BACK.test(text) ? undefined : CLEAR_EXIT.map(p => text.match(p)?.[0]).find(Boolean)
    return words ? [{ n, type: 'leaving', rivals: [], words }] : []
  })
}

export interface MomentSummary {
  leaving:   number[]
  /** Long-time or repeat users who are still happy. An angry one explains leaving, not staying. */
  staying:   number[]
  rivals:    { people: number[]; apps: Array<{ name: string; better: number[]; worse: number[] }> }
}

export function summariseMoments(found: Moment[], reviews: StoredReview[]): MomentSummary {
  const all    = [...found, ...clearExits(reviews)]
  const people = (type: MomentType, rival?: string) =>
    [...new Set(all.filter(m => m.type === type && (!rival || m.rivals.includes(rival))).map(m => m.n))]
  const happier = new Set(people('prefers_this'))
  const apps = [...new Set(all.flatMap(m => m.rivals))]
    .map(name => ({ name, better: people('prefers_rival', name), worse: people('prefers_this', name) }))
    .sort((a, b) => b.better.length - a.better.length || b.worse.length - a.worse.length)
  const leaving = people('leaving').filter(n => !happier.has(n))
  const rivalFans = people('prefers_rival')
  return {
    leaving,
    staying:   people('returning').filter(n => (reviews[n].rating ?? 0) >= HAPPY_RATING && !leaving.includes(n) && !rivalFans.includes(n)),
    rivals:    { people: rivalFans, apps },
  }
}
