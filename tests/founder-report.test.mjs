import test from 'node:test'
import assert from 'node:assert/strict'
import { buildFounderReport, buildVerdict, findReportProblems, quotesIn, reportableThemes } from '../lib/founder/build.ts'
import { claimBatches, parseChecks, parseDraft, parseOpenings } from '../lib/groq/founder-passes.ts'

const texts = ['Delivery was late by 40 minutes', 'Very late delivery, call 9876543210', 'late again, refund denied', 'Fast and easy to order', 'Easy to order food here']
const reviews = texts.map((text, i) => ({ id: `id${i}`, playId: `p${i}`, text, rating: i < 3 ? 1 : 5, date: '2026-12-10T00:00:00Z', thumbsUp: 0 }))
const theme = (id, name, kind, count) => ({ id, name, kind, count, definition: 'd', signal_type: 'churn', reviewNumbers: [], percentage: 1, avgRating: 1 })
const stats = [theme('T1', 'Late delivery', 'complaint', 30), theme('T2', 'Easy ordering', 'praise', 20)]
const candidates = { T1: [0, 1, 2], T2: [3, 4] }
const snapshot = { fetched: 750, usable: 600, analysed: 5, stars: { 1: 3, 2: 0, 3: 0, 4: 0, 5: 2 }, oldestDate: 'a', newestDate: 'b' }

test('the draft may only cite reviews offered under that theme', () => {
  const draft = parseDraft({
    themes: [{ theme_id: 'T1', finding: 'Orders arrive late (R0)', quote_ids: ['R0', 'R3', 'R99'] }, { theme_id: 'T9', finding: 'x', quote_ids: ['R0'] }, { theme_id: 'T2', finding: 'Ordering is easy', quote_ids: [] }],
    fixes: [{ theme_id: 'T1', do: 'Show an honest arrival time', because: 'Orders arrive late', check: 'Measure late orders', quote_ids: ['R1'] }, { theme_id: 'T2', do: 'Change praise', because: 'b', quote_ids: ['R3'] }],
    unknowns: ['How many orders arrive late?', 'What share wait 30 minutes?'],
  }, { stats, candidates })
  assert.deepEqual(draft.claims, [{ id: 'T:T1', topic: 'Late delivery', text: 'Orders arrive late.', cites: [0] }, { id: 'F:T1', topic: 'Late delivery', text: 'Orders arrive late.', cites: [1] }])
  assert.equal(draft.fixes.length, 1, 'only complaints can be fixed')
  assert.deepEqual(draft.unknowns, ['How many orders arrive late?'])
})

test('suggestions with made-up targets are dropped', () => {
  const draft = parseDraft({ fixes: [{ theme_id: 'T1', do: 'Deliver within 10 minutes', because: 'late', quote_ids: ['R1'] }] }, { stats, candidates })
  assert.equal(draft.fixes.length, 0)
})

test('claims without real proof are dropped and unsupported ones are rewritten', () => {
  const claims = [{ id: 'A', text: 'Orders arrive late.', cites: [0, 2] }, { id: 'B', text: 'Support is rude.', cites: [0] }, { id: 'C', text: 'Every order is late.', cites: [1] }, { id: 'D', text: 'Late by 90 minutes.', cites: [0] }, { id: 'E', text: 'x.', cites: [0] }]
  const proven = parseChecks({ results: [
    { id: 'C1', proof: [{ id: 'R0', words: 'was late' }, { id: 'R2', words: 'late again' }, { id: 'R1', words: 'late delivery' }], unsupported_part: null },
    { id: 'C2', proof: [{ id: 'R0', words: 'staff were rude' }] },
    { id: 'c3', proof: [{ id: 'R1', words: 'late delivery' }], unsupported_part: 'every', rewrite: 'an order came late' },
    { id: 'C4', proof: [{ id: 'R0', words: 'was late' }], unsupported_part: 'none' },
    { id: 'C5', about_topic: false, proof: [{ id: 'R0', words: 'was late' }] },
  ] }, claims, reviews)
  assert.deepEqual(proven, [{ id: 'A', text: 'Orders arrive late.', proof: [2, 0] }, { id: 'C', text: 'An order came late.', proof: [1] }])
})

test('openings need two proofs, and overpromising ad lines are removed', () => {
  const proof = [{ id: 'R0', words: 'was late' }, { id: 'R1', words: 'very late delivery' }]
  const openings = parseOpenings({ openings: [
    { situation: 'When dinner is late', line: 'Dinner that always arrives', proof }, { situation: 'When dinner is late', line: '“Honest arrival times”', proof },
    { situation: 'When x', line: 'ok line', proof: proof.slice(0, 1) },
  ] }, 'Foodly', reviews, [0, 1, 2])
  assert.deepEqual(openings.map(o => o.line), [null, 'Honest arrival times'])
})

test('claims are checked in small batches', () => {
  assert.deepEqual(claimBatches(Array.from({ length: 17 }, (_, i) => ({ id: String(i) }))).map(b => b.length), [6, 6, 5])
  assert.deepEqual(claimBatches([]), [])
})

const build = (extra = {}) => buildFounderReport({
  app: 'Foodly', stats, candidates, reviews, snapshot, moments: [], openings: [],
  draft: { claims: [], fixes: [{ themeId: 'T1', action: 'Show an honest time.', check: 'Measure it.' }], unknowns: [] },
  proven: [{ id: 'F:T1', text: 'Orders arrive late.', proof: [1] }], ...extra,
})

test('the report uses counted numbers and hides private details', () => {
  const report = build()
  assert.equal(report.verdict, 'What people like most about Foodly: easy ordering. The biggest complaint: late delivery.')
  assert.equal(report.fixes[0].count, 30)
  assert.equal(report.fixes[0].quotes[0].text, 'Very late delivery, call [phone hidden]')
  assert.equal(report.complaints[0].finding, null, 'an unproven finding is left out, the theme stays')
  assert.equal(report.staying.isEnough, false)
  assert.deepEqual(report.staying.quotes, [])
})

test('a fix nobody could prove is left out, and the gate says so', () => {
  const report = build({ proven: [] })
  assert.equal(report.fixes.length, 0)
  const byId = new Map(reviews.map(r => [r.id, r.text]))
  assert.deepEqual(findReportProblems(report, byId), ['no fix could be proven'])
  assert.deepEqual(findReportProblems(build(), byId), [])
  assert.equal(quotesIn(build()).length, 6)
  assert.equal(findReportProblems(build(), new Map()).length, 1, 'altered quotes are caught')
})

test('small or misfiled themes never reach the report', () => {
  assert.deepEqual(reportableThemes([...stats, theme('T3', 'Rare', 'complaint', 4)], ['T2']).map(t => t.id), ['T1'])
  assert.match(buildVerdict('Foodly', [stats[0]]), /^No single thing/)
})
