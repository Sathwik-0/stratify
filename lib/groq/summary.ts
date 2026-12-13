import type { ThemeStats } from '@/lib/intelligence/evidence'
import { allowedPercents, mapStrings, stripInventedNumbers } from '@/lib/intelligence/numbers'
import { record, type CallContext } from './client'

/** The compact brief the playbook and investment passes share. */
export function buildBrief(companyName: string, analysis: Record<string, any>, stats: ThemeStats[]): string {
  const headline = (key: string) => analysis[key]?.insufficient_evidence ? 'not enough evidence' : analysis[key]?.headline
  return `App: ${companyName}
Verdict: ${analysis.one_line_insight}
What users value: ${headline('money_engine')}
What keeps them: ${headline('retention_architecture')}
Biggest danger: ${headline('failure_surface')} (risk: ${analysis.failure_surface?.risk_level ?? 'unclear'})
Opening: ${headline('strategic_opportunity')}

Themes (share of reviews analysed):
${stats.map(t => `${t.id} [${t.kind}] ${t.name}: ${t.percentage}% (${t.count} reviews). ${t.definition}`).join('\n')}`
}

/** Keeps only the theme shares we counted; forecasts like "retention rises 20%" are removed. */
export function cleanFigures(raw: Record<string, unknown>, stats: ThemeStats[], ctx: CallContext): Record<string, any> {
  const allowed = allowedPercents(stats.map(t => t.percentage), [])
  return mapStrings(raw, text => stripInventedNumbers(text, allowed, found =>
    record(ctx, { eventType: 'fallback_used', passName: 'figures', latencyMs: 0, error: `removed unsupported figure: ${found}` })))
}
