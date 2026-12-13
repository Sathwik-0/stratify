// Google Play always returns something, even for nonsense. Only accept a result whose
// title or package name actually resembles what the user typed.
const FILLER = new Set(['app', 'apps', 'the', 'a', 'an', 'for', 'and', 'of', 'official', 'india', 'android'])
const TOKEN_MATCH_MIN = 0.75
const PREFIX_MIN      = 3
export const NAME_MATCH_MIN = 0.7

function tokens(value: string): string[] {
  return value.toLowerCase().replace(/['’`]/g, '').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
}

function editSimilarity(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    previous = current
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length, 1)
}

function tokenSimilarity(query: string, candidate: string): number {
  if (query === candidate) return 1
  if (query.length >= PREFIX_MIN && candidate.startsWith(query)) return 0.9
  if (query.length <= PREFIX_MIN) return 0
  const similarity = editSimilarity(query, candidate)
  return similarity >= TOKEN_MATCH_MIN ? similarity : 0
}

/** 0-1: how much of the query is accounted for by the app's title or package name. */
export function nameMatchScore(query: string, title: string, appId = ''): number {
  const all         = tokens(query)
  const significant = all.filter(t => !FILLER.has(t))
  const wanted      = significant.length ? significant : all
  if (!wanted.length) return 0

  const titleTokens = tokens(title)
  // Joined neighbours let "big basket" match "bigbasket" and vice versa.
  const joined      = titleTokens.slice(1).map((t, i) => titleTokens[i] + t)
  const candidates  = [...titleTokens, ...joined, ...tokens(appId)]
  if (wanted.length > 1 && candidates.includes(wanted.join(''))) return 1

  const totalChars = wanted.reduce((sum, t) => sum + t.length, 0)
  const matched    = wanted.reduce(
    (sum, t) => sum + t.length * Math.max(0, ...candidates.map(c => tokenSimilarity(t, c))), 0)
  return matched / totalChars
}

export function pickBestMatch<T extends { title?: string; appId?: string }>(query: string, results: T[]): T | null {
  let best: T | null = null
  let bestScore = 0
  for (const result of results) {
    const score = nameMatchScore(query, result.title ?? '', result.appId ?? '')
    if (score > bestScore) { best = result; bestScore = score }
  }
  return bestScore >= NAME_MATCH_MIN ? best : null
}
