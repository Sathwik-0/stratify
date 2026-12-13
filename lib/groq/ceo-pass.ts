import type { z } from 'zod'
import { CeoPlaybookOutputSchema, type CeoPlaybookOutput } from '@/lib/intelligence/schemas'
import { LEVEL, mapEnum, stripIds, toText } from '@/lib/intelligence/normalize'
import type { ThemeStats } from '@/lib/intelligence/evidence'
import { MODELS, PROVIDER, callJson, record, type CallContext } from './client'
import { buildBrief, cleanFigures } from './summary'

const TEMPERATURE = 0.25
const MAX_ACTIONS = 3

export const describeZodError = (error: z.ZodError) =>
  error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join('; ').slice(0, 300)

export function normalisePlaybook(raw: Record<string, any>, stats: ThemeStats[]): unknown {
  const findTheme = (value: unknown) => {
    const text = toText(value).toLowerCase()
    const ids  = text.toUpperCase().split(/\W+/)
    return stats.find(t => ids.includes(t.id) || text.includes(t.name.toLowerCase()))?.name
  }
  const actions = (Array.isArray(raw.actions) ? raw.actions : [])
    .map((a: any) => ({
      timeframe:   toText(a?.timeframe),
      action:      stripIds(toText(a?.action)),
      rationale:   stripIds(toText(a?.rationale)),
      impact:      mapEnum(a?.impact, LEVEL, 'medium'),
      evidenceRef: findTheme(a?.theme_id),
    }))
    .filter((a: any) => a.evidenceRef) // An action that rests on no real theme is dropped.
    .slice(0, MAX_ACTIONS)
    .map((a: any, i: number) => ({ ...a, rank: i + 1 }))
  return {
    headline: stripIds(toText(raw.headline)),
    context:  stripIds(toText(raw.context)),
    actions,
    biggest_risk_ignored: stripIds(toText(raw.biggest_risk_ignored)),
    unfair_advantage:     stripIds(toText(raw.unfair_advantage)),
  }
}

/** Returns null when the model's answer is unusable; the report then simply omits this section. */
export async function generateCeoPlaybook(
  companyName: string, analysis: Record<string, any>, stats: ThemeStats[], ctx: CallContext,
): Promise<(CeoPlaybookOutput & { groundedIn: string[]; modelAttribution: unknown }) | null> {
  const raw = await callJson({
    pass: 'ceo_playbook', temperature: TEMPERATURE, maxTokens: 1500, ctx,
    system: 'You are a hands-on product operator. Recommend only what the review evidence supports. Return only a JSON object.',
    user: `${buildBrief(companyName, analysis, stats)}

Recommend exactly ${MAX_ACTIONS} actions for the next 90 days, highest leverage first. Each must fix or build on one theme above.
No outside facts and no T ids inside text. The only percentages allowed are the theme shares above, copied exactly; no targets, forecasts or other figures. Max 28 words per field.
JSON shape: {"headline": string, "context": string (why these three), "actions": [{"timeframe": string, "action": string (starts with a verb), "rationale": string (why, citing the theme's percentage), "impact": "high"|"medium"|"low", "theme_id": string}], "biggest_risk_ignored": string, "unfair_advantage": string (from praise themes, or say none is visible)}`,
  })
  const parsed = CeoPlaybookOutputSchema.safeParse(normalisePlaybook(cleanFigures(raw, stats, ctx), stats))
  if (!parsed.success) {
    record(ctx, { eventType: 'zod_validation_failed', passName: 'ceo_playbook', latencyMs: 0, error: describeZodError(parsed.error) })
    return null
  }
  return {
    ...parsed.data,
    groundedIn: parsed.data.actions.map(a => a.evidenceRef),
    modelAttribution: { model: MODELS.analysis, provider: PROVIDER, temperature: TEMPERATURE, promptVersion: 'ceo-v2-grounded' },
  }
}
