import test from 'node:test'
import assert from 'node:assert/strict'
import { scrapeReviews, ScrapeError } from '../lib/reviews/scrape.ts'
import { selectRepresentativeReviews, countStars } from '../lib/reviews/select.ts'

const raw = (i, score, text = `review number ${i} about the delivery`) =>
  ({ id: `p${i}`, text, score, date: '2026-12-01T00:00:00Z', thumbsUp: 0 })
const review = (i, rating, length) =>
  ({ playId: `p${i}`, text: `${i} ${'x'.repeat(length)}`, rating, date: null, thumbsUp: 0 })

test('keeps the real star mix instead of favouring long angry reviews', () => {
  const angry = Array.from({ length: 300 }, (_, i) => review(i, 1, 300))
  const happy = Array.from({ length: 300 }, (_, i) => review(i + 300, 5, 20))
  const picked = selectRepresentativeReviews([...angry, ...happy], { 1: 30, 2: 0, 3: 0, 4: 0, 5: 70 }, 200)
  assert.equal(picked.length, 200)
  assert.deepEqual(countStars(picked), { 1: 60, 2: 0, 3: 0, 4: 0, 5: 140 })
})

test('retries a flaky Play Store response and keeps paging until it has enough', async () => {
  let calls = 0
  const fetchPage = async () => {
    calls++
    if (calls === 1) throw new Error('socket hang up')
    return { data: Array.from({ length: 150 }, (_, i) => raw(calls * 1000 + i, 5)), nextPaginationToken: 'next' }
  }
  const { reviews, snapshot } = await scrapeReviews('com.x', { fetchPage, retryDelayMs: 1 })
  assert.equal(snapshot.fetched, 450)
  assert.equal(reviews.length, 240)
})

test('drops empty, tiny and duplicate reviews', async () => {
  const data = [raw(1, 5, 'good'), raw(2, 5, ''), raw(3, 1, 'Worst app ever made'), raw(4, 1, 'worst app ever made!!')]
  const { reviews, snapshot } = await scrapeReviews('com.x', { fetchPage: async () => ({ data }) })
  assert.equal(reviews.length, 1)
  assert.equal(snapshot.fetched, 4)
})

test('fails clearly instead of inventing a report when there are no reviews', async () => {
  await assert.rejects(
    scrapeReviews('com.x', { fetchPage: async () => ({ data: [] }) }),
    e => e instanceof ScrapeError && e.code === 'no_reviews_found')
  let calls = 0
  await assert.rejects(
    scrapeReviews('com.x', { fetchPage: async () => { calls++; throw new Error('App not found (404)') }, retryDelayMs: 1 }),
    e => e.code === 'app_not_found')
  assert.equal(calls, 1, 'a missing app is not retried')
})
