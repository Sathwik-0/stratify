import test from 'node:test'
import assert from 'node:assert/strict'
import { hasOnlyNumbersFrom, isOverpromise, maskPrivate, midSentence, positionOfWords, tidySentence } from '../lib/founder/text.ts'
import { confirmRivals, rivalsIn } from '../lib/founder/rivals.ts'
import { clearExits, momentPool, parseMoments, summariseMoments } from '../lib/founder/moments.ts'

const review = (text, rating = 1) => ({ id: `id-${text.length}`, playId: 'p', text, rating, date: '2026-12-10T00:00:00Z', thumbsUp: 0 })

test('proof must really be in the review, as whole words', () => {
  assert.equal(positionOfWords('Refund NOT given!!', 'refund not given'), 0)
  assert.equal(positionOfWords('The refund came quickly', 'refund not given'), -1)
  assert.equal(positionOfWords('they cancelled it', 'cancel'), -1, 'part of a word is not proof')
  assert.equal(positionOfWords('bad', 'bad'), -1, 'too short to prove anything')
  assert.equal(positionOfWords('late by an hour and then no refund came', 'late by an hour... no refund came'), 0, 'two joined snippets')
  assert.equal(positionOfWords('late by an hour', 'late by an hour... no refund came'), -1, 'one of them is invented')
  assert.ok(positionOfWords('बहुत खराब सर्विस है', 'खराब सर्विस') > 0, 'works in Hindi')
})

test('phone numbers, emails, payment ids and order numbers are hidden', () => {
  assert.equal(maskPrivate('call me 9876543210 or a.b@gmail.com'), 'call me [phone hidden] or [email hidden]')
  assert.equal(maskPrivate('+91 98765 43210'), '[phone hidden]')
  assert.equal(maskPrivate('order OD123456789012 paid by ravi@okaxis'), 'order [number hidden] paid by [payment ID hidden]')
})

test('prices, dates and times are left alone', () => {
  const text = 'paid ₹12000 on 12-12-2026 at 10.30, order above rs 399, 100000 rupees'
  assert.equal(maskPrivate(text), text)
})

test('a number in a claim must come from its reviews', () => {
  assert.equal(hasOnlyNumbersFrom('Orders take 30 minutes', ['took 30 mins']), true)
  assert.equal(hasOnlyNumbersFrom('Orders take 45 minutes', ['took 30 mins']), false)
})

test('sentences lose exaggeration and ad lines cannot overpromise', () => {
  assert.equal(tidySentence('support often ignores  users..'), 'Support ignores users.')
  assert.equal(isOverpromise('Support that resolves instantly'), true)
  assert.equal(isOverpromise('Support with real people'), false)
  assert.equal(midSentence('UPI failures'), 'UPI failures')
})

test('rivals must be named in the review and never include the app itself', () => {
  assert.deepEqual(rivalsIn('gpay and phone pe are fine', 'PhonePe'), ['Google Pay'])
  assert.deepEqual(rivalsIn('instamart is late', 'Swiggy'), [])
  assert.deepEqual(confirmRivals('Blinkit', 'use blinkit or amazon', 'Zepto'), ['Blinkit'])
  assert.deepEqual(confirmRivals('Blinkit', 'use something else', 'Zepto'), [])
  assert.deepEqual(confirmRivals('other apps', 'other apps are better', 'Zepto'), [])
  assert.deepEqual(confirmRivals('Milkbasket', 'Milkbasket is better', 'Zepto'), ['Milkbasket'])
})

test('invented or vague moments are dropped', () => {
  const reviews = [review('I am moving to blinkit, it is better'), review('good app for every day use', 5), review('using it daily for 2 years', 5)]
  const items = [
    { id: 'R0', type: 'prefers_rival', rival: 'Blinkit', words: 'it is better' },
    { id: 'R0', type: 'leaving', words: 'I uninstalled the app' },
    { id: 'R1', type: 'returning', words: 'good app for every day use' },
    { id: 'R2', type: 'returning', words: 'using it daily for 2 years' },
    { id: 'R9', type: 'leaving', words: 'anything at all' },
  ]
  const moments = parseMoments({ items }, [0, 1, 2], reviews, 'Zepto')
  assert.deepEqual(moments.map(m => [m.n, m.type]), [[0, 'prefers_rival'], [2, 'returning']])
  assert.deepEqual(momentPool(reviews, 'Zepto'), [0, 1, 2])
})

test('clear exits are caught by code, but not people who came back', () => {
  const reviews = ['fees?? Time to uninstall zepto.', 'I decided to stop using it', 'Un-Installing it after 5 years', 'I uninstalled and installed it again, works', 'do not uninstall, it is good'].map(t => review(t))
  assert.deepEqual(clearExits(reviews).map(m => m.n), [0, 1, 2])
})

test('each person counts once and happier switchers are not leavers', () => {
  const reviews = [review('a'), review('b')]
  const summary = summariseMoments([
    { n: 0, type: 'prefers_rival', rivals: ['Blinkit', 'Amazon'], words: 'x' },
    { n: 0, type: 'leaving', rivals: [], words: 'x' }, { n: 0, type: 'leaving', rivals: [], words: 'y' },
    { n: 1, type: 'leaving', rivals: [], words: 'x' }, { n: 1, type: 'prefers_this', rivals: ['Blinkit'], words: 'better than' },
  ], reviews)
  assert.deepEqual(summary.leaving, [0])
  assert.deepEqual(summary.rivals.people, [0])
  assert.deepEqual(summary.rivals.apps.map(a => [a.name, a.better.length, a.worse.length]), [['Blinkit', 1, 1], ['Amazon', 1, 0]])
})

test('only happy repeat users explain why people stay', () => {
  const reviews = [review('x', 5), review('x', 1), review('x', 5)]
  const returning = [0, 1, 2].map(n => ({ n, type: 'returning', rivals: [], words: 'for 2 years' }))
  const summary = summariseMoments([...returning, { n: 2, type: 'leaving', rivals: [], words: 'x' }], reviews)
  assert.deepEqual(summary.staying, [0])
})

test('a warning to leave is not counted as leaving', () => {
  const reviews = [
    review("It's good, keep getting offers. BUT guys reduce size, I may uninstall it.", 5),
    review('Am going to uninstall this app. Becos of this issue.', 5),
    review('Fix the refunds or I will uninstall if this continues'),
  ]
  const items = [
    { id: 'R0', type: 'leaving', words: 'I may uninstall it' },
    { id: 'R1', type: 'leaving', words: 'Am going to uninstall this app' },
    { id: 'R2', type: 'leaving', words: 'I will uninstall if this continues' },
  ]
  assert.deepEqual(parseMoments({ items }, [0, 1, 2], reviews, 'CRED').map(m => m.n), [1])
})

test('theme names read as plain words, not Title Case labels', async () => {
  const { plainThemeName } = await import('../lib/founder/text.ts')
  assert.equal(plainThemeName('Fast Transaction Speed Praise'), 'Fast transaction speed')
  assert.equal(plainThemeName('Ease of Use and UI Praise'), 'Ease of use and UI')
  assert.equal(plainThemeName('Balance/Transaction Display Bugs'), 'Balance/transaction display bugs')
  assert.equal(plainThemeName('Missing or No Cashback'), 'Missing or no cashback')
  assert.equal(plainThemeName('App Performance Slow'), 'App performance slow')
  assert.equal(plainThemeName('UPI payment failures'), 'UPI payment failures')
  assert.equal(plainThemeName('Cashback/reward points useless'), 'Cashback/reward points useless')
  assert.equal(plainThemeName('Forced biometric for UPI'), 'Forced biometric for UPI')
  assert.equal(plainThemeName('Late Delivery'), 'Late Delivery')
})

test('advice to others is not counted as the writer leaving', () => {
  const reviews = [
    review('please uninstall this app , this is worst'),
    review("please don't download this nor order any thing"),
    review('Never install'),
    review("very very bad and worst service and I'm not going to use Swiggy any more"),
    review('finally deleted the account and app. thank you.'),
  ]
  const items = [
    { id: 'R0', type: 'leaving', words: 'please uninstall this app' },
    { id: 'R1', type: 'leaving', words: "please don't download this" },
    { id: 'R2', type: 'leaving', words: 'Never install' },
    { id: 'R3', type: 'leaving', words: "I'm not going to use Swiggy any more" },
    { id: 'R4', type: 'leaving', words: 'finally deleted the account and app' },
  ]
  assert.deepEqual(parseMoments({ items }, [0, 1, 2, 3, 4], reviews, 'Swiggy').map(m => m.n), [3, 4])
})
