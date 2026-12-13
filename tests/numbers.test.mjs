import test from 'node:test'
import assert from 'node:assert/strict'
import { allowedPercents, stripInventedNumbers } from '../lib/intelligence/numbers.ts'
import { calculateConfidence } from '../lib/quality-gate.ts'

const allowed = allowedPercents([27.9, 8.8], ['only 50% off was given'])
const cases = [
  ['Support is the top issue at 27.9% of reviews.', 'Support is the top issue at 27.9% of reviews.'],
  ['Praised by 28% of reviewers', 'Praised by 28% of reviewers'],
  ['They promised 50% off', 'They promised 50% off'],
  ['63% of complaints cite unresponsive support', 'Complaints cite unresponsive support'],
  ['Overhaul cuts complaints 50-60%, retention rises by 20%.', 'Overhaul cuts complaints, retention rises.'],
  ['High praise for speed, yet 70% complaints risk churn', 'High praise for speed, yet complaints risk churn'],
  ['Support is weak (70%) today', 'Support is weak today'],
  ['Cut wait times from 40% to 10%', 'Cut wait times'],
  ['Poor support drives 27.9% of complaints', 'Poor support drives 27.9% of reviews'],
  ['Users facing delays (≈29.2% combined) may leave', 'Users facing delays may leave'],
  ['Respond 3x faster', 'Respond faster'],
  ['Offer 24x7 support within 30 minutes', 'Offer 24x7 support within 30 minutes'],
]
for (const [input, expected] of cases) {
  test(`figures: ${input}`, () => assert.equal(stripInventedNumbers(input, allowed), expected))
}

test('one source is never labelled verified', () => {
  const result = calculateConfidence({
    reviewCount: 900, sourceCount: 1, clusterCount: 10, signalVariety: 5, newsPresent: false,
    qualityGatePassed: true, dataAgeHours: 0, structureValid: true, fullyGrounded: true,
  })
  assert.equal(result.level, 'moderate')
})
