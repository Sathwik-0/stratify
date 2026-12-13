import test from 'node:test'
import assert from 'node:assert/strict'
import { computeThemeStats, groundSection, pickCandidates } from '../lib/intelligence/evidence.ts'
import { CONTRADICTION, RECOMMENDATION, RISK, mapEnum, stripIds, toNumber } from '../lib/intelligence/normalize.ts'
import { enforceSourceDiversityMaximum } from '../lib/intelligence/signals.ts'
import { runGroundingEval } from '../lib/evals/grounding-eval.ts'
import { parseLabels, parseThemes } from '../lib/groq/themes.ts'
import { applyQuoteCheck } from '../lib/groq/check-quotes.ts'
import { buildSection } from '../lib/groq/pass3-analysis.ts'

const reviews = Array.from({ length: 20 }, (_, i) => ({
  id: `uuid-${i}`, playId: `p${i}`, text: `Review text number ${i} about delivery`, rating: i < 10 ? 1 : 5, date: '2026-12-01T00:00:00Z', thumbsUp: 0,
}))
const themes = [
  { id: 'T1', name: 'Late delivery', kind: 'complaint', definition: 'orders arrive late', signal_type: 'churn' },
  { id: 'T2', name: 'Wide choice', kind: 'praise', definition: 'many restaurants', signal_type: 'retention' },
]
const labels = Object.fromEntries(reviews.map((_, i) => [i, i < 8 ? ['T1'] : i < 10 ? [] : ['T2']]))
const stats = computeThemeStats(themes, labels, reviews)
const context = { stats, labels, reviews, candidates: pickCandidates(stats, labels, reviews) }

test('theme percentages are counted from tagged reviews, including untagged ones in the total', () => {
  assert.deepEqual(stats.map(t => [t.name, t.count, t.percentage]), [['Wide choice', 10, 50], ['Late delivery', 8, 40]])
})

test('cited ids become verbatim stored reviews and invented ids are dropped', () => {
  const result = groundSection({ theme_ids: ['T1'], quote_ids: ['R1', 'R2', 'R999', 'R9'] }, context)
  assert.equal(result.rejected, 2, 'R999 does not exist and R9 carries no theme')
  assert.equal(result.refs.length, 5)
  for (const ref of result.refs) {
    assert.equal(reviews.find(r => r.id === ref.reviewId).text, ref.extractedClaim)
    assert.equal(ref.theme, 'Late delivery', 'top-ups come only from the section\'s own theme')
  }
})

test('a section that cites nothing real gets no quotes at all', () => {
  assert.equal(groundSection({ theme_ids: ['T9'], quote_ids: ['R500'] }, context).refs.length, 0)
  assert.equal(buildSection('money_engine', { headline: 'x', theme_ids: [], quote_ids: [] }, context).section, null)
})

test('a section survives odd enum wording', () => {
  const { section, error } = buildSection('failure_surface', {
    headline: 'Late orders push people away from the app', core_assumption: 'Orders arrive on time most days',
    early_signals: 'More one star reviews mention waiting', risk_level: 'High - rising', so_what_investor: 'Watch complaint share each month',
    theme_ids: ['T1'], quote_ids: ['R1'],
  }, context)
  assert.equal(error, undefined)
  assert.equal(section.risk_level, 'high')
  assert.equal(section.evidence_refs.length, 5)
  assert.equal(section.evidence_percent, 40)
})

test('grounding check fails on an altered quote', () => {
  const stored = new Map(reviews.map(r => [r.id, r.text]))
  const keys = ['money_engine', 'retention_architecture', 'moat_analysis', 'demand_quality', 'failure_surface', 'strategic_opportunity']
  const refs = groundSection({ theme_ids: ['T1'], quote_ids: [] }, context).refs
  const good = Object.fromEntries(keys.map(k => [k, { evidence_refs: refs }]))
  assert.equal(runGroundingEval(good, stored).passed, true)
  const altered = { ...good, moat_analysis: { evidence_refs: [{ ...refs[0], extractedClaim: 'made up' }, ...refs.slice(1)] } }
  assert.equal(runGroundingEval(altered, stored).passed, false)
  assert.equal(runGroundingEval({}, stored).score, 0)
})

test('evidence from a single source is not thrown away', () => {
  const refs = Array.from({ length: 30 }, (_, i) => ({ evidenceId: `${i}`, sourceType: 'play_store', sourceName: 'x', confidence: 1, extractedClaim: 'c' }))
  assert.equal(enforceSourceDiversityMaximum(refs).length, 30)
})

test('model wording is mapped before validation', () => {
  assert.equal(mapEnum('conditional_no', RECOMMENDATION, 'x'), 'watchlist')
  assert.equal(mapEnum('Do not invest', RECOMMENDATION, 'x'), 'pass')
  assert.equal(mapEnum('engagement_vs_retention', CONTRADICTION, 'x'), 'hype_vs_usage')
  assert.equal(mapEnum('High', RISK, 'x'), 'high')
  const unmapped = []
  assert.equal(mapEnum('banana', RISK, 'medium', 'risk', (f, v) => unmapped.push([f, v])), 'medium')
  assert.deepEqual(unmapped, [['risk', 'banana']])
  assert.equal(toNumber('7/10', 1, 10), 7)
  assert.equal(toNumber('none', 1, 10), null)
})

test('review ids never leak into prose', () => {
  assert.equal(stripIds('Delays hurt trust (R12, R4) and T3 grows.'), 'Delays hurt trust and grows.')
  assert.equal(stripIds('R&D and 5 star'), 'R&D and 5 star')
})

test('labels: tolerates format drift, ignores unknown reviews and themes', () => {
  const parsed = parseLabels('0: T1,T2\nR1: t2\n2: 0\n- 3 = T1\n77: T1\nnoise\n4: T9', [0, 1, 2, 3, 4, 5], new Set(['T1', 'T2']))
  assert.deepEqual(parsed, { 0: ['T1', 'T2'], 1: ['T2'], 2: [], 3: ['T1'], 4: [] })
})

test('themes: drops duplicates and blanks and numbers the rest', () => {
  const parsed = parseThemes({ themes: [
    { name: 'Late delivery', kind: 'Negative', definition: 'arrives late', signal_type: 'churn' },
    { name: 'late delivery', kind: 'complaint', definition: 'arrives late' }, { name: '' },
    { name: 'Good offers', kind: 'praise', definition: 'likes discounts', signal_type: 'price' },
    { name: 'Positive overall experience', kind: 'praise', definition: 'likes the app' },
  ] })
  assert.deepEqual(parsed.map(t => [t.id, t.name, t.kind, t.signal_type]),
    [['T1', 'Late delivery', 'complaint', 'churn'], ['T2', 'Good offers', 'praise', 'pricing']])
})

test('misfiled quotes are removed and a mostly misfiled theme is dropped', () => {
  const checked = applyQuoteCheck(stats, { T1: [0, 1, 2, 3], T2: [10, 11, 12, 13] }, new Set([0, 10, 11, 12]))
  assert.deepEqual(checked, { candidates: { T1: [1, 2, 3] }, droppedThemes: ['T2'], accuracy: 50 })
})

test('quotes are not repeated across sections while fresh ones remain', () => {
  const first  = groundSection({ theme_ids: ['T2'], quote_ids: [] }, context)
  const second = groundSection({ theme_ids: ['T2', 'T1'], quote_ids: first.numbers.map(n => `R${n}`) }, context, new Set(first.numbers))
  assert.equal(second.numbers.some(n => first.numbers.includes(n)), false)
})
