// Tracks each model's tokens-per-minute budget from Groq's response headers, so we wait
// *before* a call that would be rejected. Adapts by itself if the account moves to a higher tier.
interface Budget { limit: number; remaining: number; at: number }
type HeaderBag = { get(name: string): string | null }

const CHARS_PER_TOKEN = 3.6
const SAFETY_TOKENS   = 150
const MINUTE_MS       = 60_000

export class Pacer {
  private budgets = new Map<string, Budget>()

  estimate(text: string): number {
    return Math.ceil(text.length / CHARS_PER_TOKEN) + SAFETY_TOKENS
  }

  observe(model: string, headers: HeaderBag, now = Date.now()) {
    const limit     = Number(headers.get('x-ratelimit-limit-tokens'))
    const remaining = Number(headers.get('x-ratelimit-remaining-tokens'))
    if (limit > 0 && Number.isFinite(remaining)) this.budgets.set(model, { limit, remaining, at: now })
  }

  waitMs(model: string, needed: number, now = Date.now()): number {
    const budget = this.budgets.get(model)
    if (!budget) return 0
    const perMs     = budget.limit / MINUTE_MS
    const available = Math.min(budget.limit, budget.remaining + (now - budget.at) * perMs)
    const shortfall = Math.min(needed, budget.limit) - available
    return shortfall > 0 ? Math.ceil(shortfall / perMs) : 0
  }
}
