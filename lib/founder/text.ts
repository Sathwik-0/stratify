const MIN_PROOF_CHARS = 6

/** Lower case, letters and digits only, so punctuation never hides a match. */
export const normalise = (text: unknown): string =>
  String(text ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}₹]+/gu, ' ').trim()

/** Where the words appear in the review, or -1. Guards against quotes the AI made up. */
export function positionOfWords(review: string | undefined, words: unknown): number {
  // The AI sometimes joins two snippets with "...". Each one must be in the review.
  const snippets  = String(words ?? '').split(/\.{3,}|…/).map(normalise).filter(Boolean)
  const positions = snippets.map(s => s.length < MIN_PROOF_CHARS ? -1 : ` ${normalise(review)} `.indexOf(` ${s} `))
  return positions.length && positions.every(at => at >= 0) ? Math.min(...positions) : -1
}

const PRIVATE: Array<[RegExp, string]> = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email hidden]'],
  [/\b[\w.-]{2,}@[a-z]{2,}\b/gi, '[payment ID hidden]'],
  [/(?<![\w₹])(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[phone hidden]'],
  [/(?<![\w₹])[a-z]{0,8}[-_#]?\d{8,}[a-z0-9]*/gi, '[number hidden]'],
]

/** Reviews are public, but a report should not repeat someone's phone or order number. */
export const maskPrivate = (text: string): string =>
  PRIVATE.reduce((masked, [pattern, label]) => masked.replace(pattern, label), text)

const numbersIn = (text: string) => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map(n => n.replace(/,/g, ''))

export function hasOnlyNumbersFrom(claim: string, sources: string[]): boolean {
  const known = new Set(sources.flatMap(numbersIn))
  return numbersIn(claim).every(n => known.has(n))
}

const EXAGGERATION = /\b(?:often|always|consistently|frequently|constantly|regularly) /gi
const OVERPROMISE  = /\b(?:always|never|instant(?:ly)?|immediate(?:ly)?|right away|each|any|every|guaranteed?|exactly|perfect(?:ly)?|zero|best|fastest|cheapest|no more)\b|\d|[%₹]/i

export const isOverpromise = (line: string): boolean => OVERPROMISE.test(line)

/** One plain sentence: no exaggeration, a capital at the start and a full stop at the end. */
export function tidySentence(text: string): string {
  const plain = text.replace(EXAGGERATION, '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '')
  return plain ? `${plain.charAt(0).toUpperCase()}${plain.slice(1)}.` : ''
}

/** "Poor support" becomes "poor support" mid-sentence, but "UPI failures" stays as it is. */
export const midSentence = (name: string): string =>
  /^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name

const LABEL_WORD = /\s+(?:praise|complaints?)$/i
/** Words kept as written: UI, UPI, PIN, KYC, 2FA. */
const KEEP_CASE  = /^(?:[A-Z0-9]{2,}s?|[A-Z][a-z]*[A-Z]\w*)$/

/** "Fast Transaction Speed Praise" becomes "Fast transaction speed"; "UPI failures" stays as it is. */
export function plainThemeName(name: string): string {
  const trimmed = name.replace(/\s+/g, ' ').trim()
  const bare    = trimmed.replace(LABEL_WORD, '') || trimmed
  const words   = bare.split(' ')
  const isTitle = words.filter(w => /^[a-z]/i.test(w)).length >= 3 && words.filter(w => /^[a-z]/.test(w) && w.length > 3).length === 0
  if (!isTitle) return bare
  let first = true
  return words.map(w => w.replace(/[^/]+/g, part => {
    const keep = first || KEEP_CASE.test(part)
    first = false
    return keep ? part : part.toLowerCase()
  })).join(' ')
}
