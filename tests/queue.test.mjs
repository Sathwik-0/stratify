import test from 'node:test'
import assert from 'node:assert/strict'
import { describeWait, estimateWaitMs } from '../lib/queue/estimate.ts'
import { decideSettlement } from '../lib/queue/settle.ts'

const MIN = 60_000, HOUR = 60 * MIN, now = Date.UTC(2026, 11, 13, 12)
const entry = (patch = {}) => ({ id: 'e', company_id: 'c', source: 'library', status: 'running', job_id: 'j', attempts: 1, not_before: null, last_error: null, created_at: '', started_at: new Date(now - MIN).toISOString(), finished_at: null, ...patch })
const job = (status, metadata = {}, error_message = null) => ({ status, metadata, error_message })

test('a free slot means minutes, and each report ahead adds to it', () => {
  assert.equal(estimateWaitMs({ now, startedAt: [], ahead: 0 }), 5 * MIN)
  assert.equal(estimateWaitMs({ now, startedAt: [], ahead: 2 }), 15 * MIN)
})

test('a full day waits for the oldest report to age out', () => {
  const startedAt = [now - 20 * HOUR, now - 22 * HOUR]
  assert.equal(estimateWaitMs({ now, startedAt, ahead: 0, totalCap: 2 }), 2 * HOUR + 5 * MIN)
  assert.equal(estimateWaitMs({ now, startedAt, ahead: 1, totalCap: 2 }), 4 * HOUR + 5 * MIN)
})

test('reports older than 24 hours do not count, and a quota pause is respected', () => {
  assert.equal(estimateWaitMs({ now, startedAt: [now - 25 * HOUR], ahead: 0, totalCap: 1 }), 5 * MIN)
  assert.equal(estimateWaitMs({ now, startedAt: [], ahead: 0, notBefore: now + 2 * HOUR }), 2 * HOUR + 5 * MIN)
})

test('waits are described in plain words and rounded up', () => {
  assert.equal(describeWait(30_000), 'about 1 minute')
  assert.equal(describeWait(9 * MIN), 'about 9 minutes')
  assert.equal(describeWait(2 * HOUR + 3 * MIN), 'about 3 hours')
})

test('a finished job closes its entry and a working job is left alone', () => {
  assert.equal(decideSettlement(entry(), job('completed'), now).status, 'done')
  assert.equal(decideSettlement(entry(), job('analyzing'), now), null)
})

test('running out of quota requeues with the same job and gives the slot back', () => {
  const patch = decideSettlement(entry(), job('classifying', { quotaPaused: true, notBefore: now + HOUR }), now)
  assert.deepEqual(patch, { status: 'queued', started_at: null, not_before: new Date(now + HOUR).toISOString() })
  assert.equal(decideSettlement(entry({ attempts: 8 }), job('classifying', { quotaPaused: true }), now).status, 'failed')
})

test('background failures retry a few times, visitor and permanent failures do not', () => {
  assert.equal(decideSettlement(entry(), job('failed', { retryable: true }, 'x'), now).status, 'queued')
  assert.equal(decideSettlement(entry({ attempts: 3 }), job('failed', { retryable: true }), now).status, 'failed')
  assert.equal(decideSettlement(entry(), job('failed', { retryable: false }), now).status, 'failed')
  assert.equal(decideSettlement(entry({ source: 'visitor' }), job('failed', { retryable: true }), now).status, 'failed')
})

test('an entry whose worker died before creating a job is requeued after a few minutes', () => {
  assert.equal(decideSettlement(entry({ job_id: null }), null, now), null)
  assert.equal(decideSettlement(entry({ job_id: null, started_at: new Date(now - 10 * MIN).toISOString() }), null, now).status, 'queued')
})
