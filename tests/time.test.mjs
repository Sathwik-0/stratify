import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDbTimestamp } from '../lib/time.ts'

const EXPECTED = Date.UTC(2026, 4, 29, 7, 57, 56)

test('reads a timestamp without an offset as UTC', () => {
  assert.equal(parseDbTimestamp('2026-05-29T07:57:56'), EXPECTED)
  assert.equal(parseDbTimestamp('2026-05-29 07:57:56'), EXPECTED)
})

test('respects an explicit offset', () => {
  assert.equal(parseDbTimestamp('2026-05-29T07:57:56Z'), EXPECTED)
  assert.equal(parseDbTimestamp('2026-05-29T07:57:56+00:00'), EXPECTED)
  assert.equal(parseDbTimestamp('2026-05-29T13:27:56+05:30'), EXPECTED)
})

test('returns NaN for a missing value', () => {
  assert.ok(Number.isNaN(parseDbTimestamp(null)))
})
