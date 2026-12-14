import test from 'node:test'
import assert from 'node:assert/strict'
import { cardsWithReports, readyFirst } from '../lib/explore.ts'

test('hides a card when its company has no saved report', () => {
  const cards = [{ company_id: 'zepto' }, { company_id: 'zomato' }]
  assert.deepEqual(cardsWithReports(cards, ['zepto']), [{ company_id: 'zepto' }])
})

test('lists ready companies first and keeps the order within each group', () => {
  const companies = ['a', 'b', 'c', 'd'].map(slug => ({ slug }))
  const sorted = readyFirst(companies, slug => slug === 'b' || slug === 'd')
  assert.deepEqual(sorted.map(c => c.slug), ['b', 'd', 'a', 'c'])
})
