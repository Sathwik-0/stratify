import { normalise } from './text'

/** Names and nicknames reviewers use. Apps not listed still count if the review names them. */
const KNOWN: Array<[string, RegExp]> = [
  ['Blinkit',            /\b(?:blink ?it|grofers)\b/i],
  ['Swiggy / Instamart', /\b(?:swiggy|insta ?mart)\b/i],
  ['Zepto',              /\bzepto\b/i],
  ['Zomato',             /\bzomato\b/i],
  ['BigBasket',          /\b(?:big ?basket|bb ?now)\b/i],
  ['Flipkart',           /\bflipkart\b/i],
  ['Amazon',             /\bamazon\b/i],
  ['Myntra',             /\bmyntra\b/i],
  ['Meesho',             /\bmeesho\b/i],
  ['JioMart',            /\bjio ?mart\b/i],
  ['DMart',              /\bd-?mart\b/i],
  ['Google Pay',         /\b(?:google ?pay|g ?pay)\b/i],
  ['PhonePe',            /\bphone ?pe\b/i],
  ['Paytm',              /\bpay ?tm\b/i],
  ['CRED',               /\bcred\b/i],
  ['BHIM',               /\bbhim\b/i],
  ['MobiKwik',           /\bmobi ?kwik\b/i],
  ['Groww',              /\bgroww\b/i],
  ['Zerodha',            /\b(?:zerodha|kite)\b/i],
  ['Upstox',             /\bupstox\b/i],
  ['Angel One',          /\bangel ?(?:one|broking)\b/i],
  ['Dhan',               /\bdhan\b/i],
  ['INDmoney',           /\bind ?money\b/i],
  ['Uber',               /\buber\b/i],
  ['Ola',                /\bola\b/i],
  ['Rapido',             /\brapido\b/i],
  ['Namma Yatri',        /\bnamma ?yatri\b/i],
]

/** Swiggy's own reviews mention Instamart; that is not a rival. */
const isSelf = (rival: string, app: string) => {
  const [a, b] = [normalise(rival), normalise(app)]
  return a.split(' ')[0] === b.split(' ')[0] || KNOWN.some(([name, pattern]) => name === rival && pattern.test(app))
}

export function rivalsIn(text: string, app: string): string[] {
  return KNOWN.filter(([name, pattern]) => pattern.test(text) && !isSelf(name, app)).map(([name]) => name)
}

/** Keeps a rival the AI reported only if this review really names it. */
export function confirmRivals(reported: unknown, review: string, app: string): string[] {
  const name  = String(reported ?? '').trim()
  const known = rivalsIn(name, app).filter(rival => rivalsIn(review, app).includes(rival))
  if (known.length) return known
  const isNamed = name.length >= 3 && name.length <= 30 && ` ${normalise(review)} `.includes(` ${normalise(name)} `)
  const isKnown = KNOWN.some(([, pattern]) => pattern.test(name))
  return isNamed && !isKnown && !isSelf(name, app) && !/\b(?:apps?|others?|competitors?|platforms?)\b/i.test(name) ? [name] : []
}
