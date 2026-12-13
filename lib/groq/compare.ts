import { CompareOutputSchema, type CompareOutput } from '@/lib/intelligence/schemas'
import { allowedPercents, mapStrings, stripInventedNumbers } from '@/lib/intelligence/numbers'
import { toNumber, toText, toTextList } from '@/lib/intelligence/normalize'
import { callJson } from './client'

export interface ComparableApp {
  name:        string
  insight:     string
  reviewCount: number
  themes:      Array<{ name: string; percentage: number; summary: string }>
}

const describe = (app: ComparableApp) => `${app.name} (${app.reviewCount} reviews). ${app.insight}
${app.themes.map(t => `- ${t.name}: ${t.percentage}%. ${t.summary}`).join('\n')}`

/** Returns null when the model's answer is unusable. Callers must show an error, not a stand-in. */
export async function compareCompanies(a: ComparableApp, b: ComparableApp): Promise<CompareOutput | null> {
  const raw = await callJson({
    pass: 'compare', temperature: 0.2, maxTokens: 1500,
    system: 'You compare two apps using only what their users wrote in reviews. Return only a JSON object.',
    user: `Themes from Google Play reviews, with the share of each app's reviews that mention them:

${describe(a)}

${describe(b)}

Compare what users of each app praise and complain about.
Rules:
- Use only the themes above. Say nothing about company size, cities, funding, operations, brand, revenue or strategy: the reviews do not show it.
- The only percentages allowed are the ones above, copied exactly and attached to their own app and theme.
- A theme missing from one app means its reviewers did not raise it much, not that the problem does not exist.
- Plain English, one or two sentences per field, at least 15 words each.
JSON shape: {"winner": "${a.name}" or "${b.name}" (whose reviewers are happier overall), "verdict": string (why, from themes), "key_differences": [3 strings, each citing a theme], "strategic_insight": string (what each can learn from the other's reviews), "moat_comparison": string (which praise themes keep users in each app), "risk_comparison": string (which complaint themes are more likely to make users leave), "confidence": integer 0-100}`,
  })

  const allowed = allowedPercents([...a.themes, ...b.themes].map(t => t.percentage), [])
  const clean   = mapStrings(raw, text => stripInventedNumbers(text, allowed)) as Record<string, unknown>
  const winner  = toText(clean.winner)
  const parsed  = CompareOutputSchema.safeParse({
    winner:            [a.name, b.name].find(name => name === winner || name.startsWith(winner) || winner.startsWith(name)),
    verdict:           toText(clean.verdict),
    key_differences:   toTextList(clean.key_differences),
    strategic_insight: toText(clean.strategic_insight),
    moat_comparison:   toText(clean.moat_comparison),
    risk_comparison:   toText(clean.risk_comparison),
    confidence:        toNumber(clean.confidence, 0, 100),
  })
  if (!parsed.success) console.error('[compare] unusable model output:', parsed.error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join('; '))
  return parsed.success ? parsed.data : null
}
