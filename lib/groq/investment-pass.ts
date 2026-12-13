import { InvestmentOutputSchema, type InvestmentOutput } from '@/lib/intelligence/schemas'
import { RECOMMENDATION, mapEnum, stripIds, toNumber, toText, toTextList } from '@/lib/intelligence/normalize'
import type { ThemeStats } from '@/lib/intelligence/evidence'
import { MODELS, PROVIDER, callJson, record, type CallContext } from './client'
import { describeZodError } from './ceo-pass'
import { buildBrief, cleanFigures } from './summary'

const TEMPERATURE = 0.2
// Founder credibility is fixed at "no data" below: reviews cannot show it.
const SCORED = ['market_clarity', 'moat_strength', 'scalability', 'retention_confidence'] as const

export function normaliseInvestment(raw: Record<string, any>): unknown {
  const conviction = toNumber(raw.conviction_score, 0, 100)
  const scenario = (value: any) => ({
    thesis:     stripIds(toText(value?.thesis)),
    key_points: toTextList(value?.key_points).map(stripIds),
    scenario:   stripIds(toText(value?.scenario)),
  })
  return {
    // "0.62" means 62%.
    conviction_score:       conviction !== null && conviction > 0 && conviction < 1 ? Math.round(conviction * 100) : conviction,
    recommendation:         mapEnum(raw.recommendation, RECOMMENDATION, 'watchlist'),
    confidence_explanation: stripIds(toText(raw.confidence_explanation)),
    investor_readiness: {
      ...Object.fromEntries(SCORED.map(key => [key, {
        score:     toNumber(raw.investor_readiness?.[key]?.score, 0, 10),
        rationale: stripIds(toText(raw.investor_readiness?.[key]?.rationale)),
      }])),
      founder_credibility: { score: 0, rationale: 'Reviews say nothing about the founders' },
    },
    bull_case: scenario(raw.bull_case),
    bear_case: scenario(raw.bear_case),
  }
}

/** Returns null when the model's answer is unusable; the report then simply omits this section. */
export async function generateInvestmentAnalysis(
  companyName: string, analysis: Record<string, any>, stats: ThemeStats[], ctx: CallContext,
): Promise<(InvestmentOutput & { sourceDiversityMinimumMet: boolean; modelAttribution: unknown }) | null> {
  const readinessShape = SCORED.map(k => `"${k}": {"score": integer 0-10, "rationale": string}`).join(', ')
  const raw = await callJson({
    pass: 'investment_analysis', temperature: TEMPERATURE, maxTokens: 1700, ctx,
    system: 'You are a seed investor reading user reviews as one diligence input. Reason only from the evidence given. Return only a JSON object.',
    user: `${buildBrief(companyName, analysis, stats)}

This is a single source (app reviews), so keep conviction modest. No outside facts and no T ids inside text. The only percentages allowed are the theme shares above, copied exactly; no targets, forecasts or other figures. Max 28 words per field.
JSON shape: {"conviction_score": integer 0-100, "recommendation": "strong_yes"|"conditional_yes"|"watchlist"|"pass", "confidence_explanation": string (what would change your mind), "investor_readiness": {${readinessShape}}, "bull_case": {"thesis": string, "key_points": [2 strings], "scenario": string}, "bear_case": {"thesis": string, "key_points": [2 strings], "scenario": string}}`,
  })
  const parsed = InvestmentOutputSchema.safeParse(normaliseInvestment(cleanFigures(raw, stats, ctx)))
  if (!parsed.success) {
    record(ctx, { eventType: 'zod_validation_failed', passName: 'investment_analysis', latencyMs: 0, error: describeZodError(parsed.error) })
    return null
  }
  const readiness = parsed.data.investor_readiness
  const overall   = Math.round(SCORED.reduce((sum, key) => sum + readiness[key].score, 0) / SCORED.length)
  return {
    ...parsed.data,
    investor_readiness: { ...readiness, overall_score: overall } as typeof readiness,
    sourceDiversityMinimumMet: false,
    modelAttribution: { model: MODELS.analysis, provider: PROVIDER, temperature: TEMPERATURE, promptVersion: 'investment-v2-grounded' },
  }
}
