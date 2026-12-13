import test from 'node:test'
import assert from 'node:assert/strict'
import { pickBestMatch } from '../lib/search-match.ts'

const app = (title, appId) => ({ title, appId })

test('accepts real apps however the name is typed', () => {
  const cases = [
    ['Blinkit', app('Blinkit: Groceries & more', 'com.grofers.customerapp')],
    ['byjus', app("BYJU'S – The Learning App", 'com.byjus.thelearningapp')],
    ['Big Basket', app('bigbasket: Grocery in minutes', 'com.bigbasket.mobileapp')],
    ['swigy', app('Swiggy: Food Instamart Dineout', 'in.swiggy.android')],
    ['Fi', app('Fi Money: UPI & Savings', 'com.epifi.paisa')],
    ['1mg', app('TATA 1mg Online Healthcare App', 'com.aranoah.healthkart.plus')],
    ['Physics Wallah', app('Physics Wallah - Live Courses', 'xyz.penpencil.physicswala')],
    ['spotify app', app('Spotify: Music and Podcasts', 'com.spotify.music')],
  ]
  for (const [query, expected] of cases) assert.equal(pickBestMatch(query, [expected]), expected, query)
})

test('rejects names that nothing on Play resembles', () => {
  assert.equal(pickBestMatch('zzqxv nothing app', [app('Nothing X', 'com.nothing.smartcenter')]), null)
  assert.equal(pickBestMatch('asdkjhqwe', [app('ASD Reader', 'com.asd.reader')]), null)
  assert.equal(pickBestMatch('', [app('Anything', 'com.any')]), null)
})

test('prefers the closest title over the first result', () => {
  const wrong = app('Groww Credit: Instant Loan App', 'in.growwcredit.dash')
  const right = app('Zerodha Kite - Trade & Invest', 'com.zerodha.kite3')
  assert.equal(pickBestMatch('Zerodha Kite', [wrong, right]), right)
})
