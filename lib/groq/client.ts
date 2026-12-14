import OpenAI from 'openai'
import { repairJSON, classifyError, nowISO, type TelemetryEvent } from '@/lib/intelligence'
import { logTelemetry } from '@/lib/quality-gate'
import { sleep } from '@/lib/retry'
import { MODELS, modelForPass } from './models'
import { Pacer } from './pacer'
import { recordDailyUsage } from './usage'

export { MODELS }
export const PROVIDER = 'groq'

export const groq = new OpenAI({
  // Keep static builds deterministic; /api/health reports missing runtime env.
  apiKey:     process.env.GROQ_API_KEY ?? 'missing-groq-key',
  baseURL:    'https://api.groq.com/openai/v1',
  maxRetries: 0, // Retries are handled here so they respect the function's time limit.
  timeout:    60_000,
})

export interface CallUsage { pass: string; model: string; promptTokens: number; completionTokens: number; latencyMs: number; waitedMs: number }

/** Carries one job's deadline and accounting through every AI call. */
export interface CallContext {
  deadline:  number
  usage:     CallUsage[]
  events:    TelemetryEvent[]
  /** Who the work is for, used in the daily token totals. */
  source?:   string
  heartbeat: () => Promise<void>
}

/** Not a failure: the work should stop here and resume from its checkpoint after `resumeInMs`. */
export class PauseError extends Error {
  readonly resumeInMs: number
  constructor(resumeInMs: number) {
    super(`Paused for ${Math.ceil(resumeInMs / 1000)}s to stay within limits`)
    this.name = 'PauseError'
    this.resumeInMs = resumeInMs
  }
}

export class DailyLimitError extends Error {
  readonly resumeInMs: number
  constructor(resumeInMs: number) {
    super('Today\'s free AI quota is used up. Please try again in a few hours.')
    this.name = 'DailyLimitError'
    this.resumeInMs = resumeInMs
  }
}

const MAX_ATTEMPTS     = 4
const CALL_RESERVE_MS  = 30_000 // Do not start a call with less time than this left.
const DAILY_WAIT_MS    = 10 * 60_000
// Quota trickles back at about 8K tokens an hour. Waiting less would only buy a call or two.
const DAILY_RESUME_MS  = 2 * 60 * 60_000
const RETRY_DELAY_MS   = 1_500
const MAX_INLINE_WAIT_MS = 75_000 // Must stay below the job lease, or another worker takes over mid-wait.
const pacer = new Pacer()

interface CallOptions {
  system:       string
  user:         string
  temperature:  number
  maxTokens:    number
  pass:         string
  json?:        boolean
  /** Medium suits judging and checking. Low is enough for tagging and writing. */
  effort?:      'low' | 'medium'
  ctx?:         CallContext
}

export function record(ctx: CallContext | undefined, event: Omit<TelemetryEvent, 'timestamp'>) {
  const full = { ...event, timestamp: nowISO() }
  logTelemetry(full)
  ctx?.events.push(full)
}

async function waitOrPause(ms: number, ctx?: CallContext) {
  if (ms <= 0) return
  if (ctx && (ms > MAX_INLINE_WAIT_MS || Date.now() + ms + CALL_RESERVE_MS > ctx.deadline)) throw new PauseError(ms)
  await ctx?.heartbeat()
  await sleep(ms)
}

function retryAfterMs(error: any): number {
  const header = Number(error?.headers?.get?.('retry-after') ?? error?.headers?.['retry-after'])
  if (Number.isFinite(header) && header > 0) return header * 1000 + 500
  return 20_000
}

export async function callText({ system, user, temperature, maxTokens, pass, json = false, effort = 'low', ctx }: CallOptions): Promise<string> {
  const model = modelForPass(pass)
  const start = Date.now()
  let waitedMs = 0

  for (let attempt = 1; ; attempt++) {
    const reserved = pacer.estimate(system + user) + maxTokens
    const pace = pacer.waitMs(model, reserved)
    await waitOrPause(pace, ctx)
    waitedMs += pace
    if (ctx && Date.now() + CALL_RESERVE_MS > ctx.deadline) throw new PauseError(1_000)
    await ctx?.heartbeat()

    const callStart = Date.now()
    try {
      const { data, response } = await groq.chat.completions.create({
        model, temperature, max_tokens: maxTokens, reasoning_effort: effort,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        ...(json ? { response_format: { type: 'json_object' as const } } : {}),
      }).withResponse()
      pacer.observe(model, response.headers)

      const choice = data.choices[0]
      const usage  = {
        pass, model, waitedMs, latencyMs: Date.now() - callStart,
        promptTokens: data.usage?.prompt_tokens ?? 0, completionTokens: data.usage?.completion_tokens ?? 0,
      }
      ctx?.usage.push(usage)
      await recordDailyUsage(ctx?.source ?? pass, model, usage.promptTokens, usage.completionTokens)
      if (choice.finish_reason === 'length') throw new Error('truncated: model ran out of output tokens')
      record(ctx, { eventType: 'pass_complete', passName: pass, latencyMs: Date.now() - start, tokenEstimate: usage.promptTokens + usage.completionTokens })
      return choice.message.content ?? ''
    } catch (error: any) {
      if (error?.headers?.get) pacer.observe(model, error.headers)
      const { retryClass, reason } = classifyError(error)
      const isRateLimit = error?.status === 429
      const wait = isRateLimit ? retryAfterMs(error) : RETRY_DELAY_MS * attempt

      if (isRateLimit && (wait > DAILY_WAIT_MS || /per day/i.test(error.message ?? ''))) {
        record(ctx, { eventType: 'pass_failed', passName: pass, latencyMs: Date.now() - start, error: 'daily_limit' })
        throw new DailyLimitError(Math.max(wait, DAILY_RESUME_MS))
      }
      // Groq reports invalid JSON mode output as a 400; another attempt usually fixes it.
      const isBadJson = /json_validate_failed|failed to (generate|validate) json/i.test(error?.message ?? '')
      if ((retryClass === 'non_retryable' && !isRateLimit && !isBadJson) || attempt >= MAX_ATTEMPTS) {
        record(ctx, { eventType: 'pass_failed', passName: pass, latencyMs: Date.now() - start, error: `${reason}: ${String(error.message).slice(0, 200)}` })
        throw error
      }
      console.log(`[${pass}] attempt ${attempt} failed, waiting ${wait}ms: ${String(error.message).slice(0, 160)}`)
      await waitOrPause(wait, ctx)
      waitedMs += wait
    }
  }
}

export async function callJson(options: CallOptions): Promise<Record<string, unknown>> {
  const PARSE_ATTEMPTS = 2
  for (let attempt = 1; ; attempt++) {
    const raw = await callText({ ...options, json: true })
    const { parsed, repaired, error } = repairJSON(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (repaired) record(options.ctx, { eventType: 'json_repaired', passName: options.pass, latencyMs: 0 })
      return parsed as Record<string, unknown>
    }
    if (attempt >= PARSE_ATTEMPTS) throw new Error(`${options.pass}: model did not return a JSON object (${error ?? 'wrong shape'})`)
  }
}
