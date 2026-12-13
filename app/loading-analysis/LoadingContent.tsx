'use client'
import { useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import QueuedPanel from './QueuedPanel'

const POLL_INTERVAL_MS = 5000
const MAX_MISSED_POLLS = 12 // about a minute of no answer before we say so
const REDIRECT_DELAY_MS = 900

const STEPS = [
  { label: 'Collect reviews',   sub: 'Recent reviews from Google Play' },
  { label: 'Read every review', sub: 'Finding themes and tagging each review' },
  { label: 'Write the report',  sub: 'Each claim is tied to real quotes' },
]
const STATUS_TO_STEP: Record<string, number> = {
  pending: 0, scraping: 0, scraped: 0, classifying: 1, analyzing: 2, completed: 3,
}

const ERROR_TITLES: Record<string, string> = {
  app_not_found:              'We could not find this app on Google Play',
  no_reviews_found:           'This app has too few reviews',
  insufficient_evidence:      'Not enough evidence for an honest report',
  scraper_timeout:            'Google Play took too long to answer',
  rate_limited:               'Google Play is limiting requests',
  scraper_internal_error:     'We could not collect the reviews',
  ai_daily_limit:             'Today\'s analysis limit has been reached',
  analysis_generation_failed: 'The report could not be finished',
  job_expired:                'This analysis took too long',
  job_not_found:              'We could not find this analysis',
}

interface Progress { status: string; step?: string; progress: number; reviewCount: number; isWaiting?: boolean }
interface Failure  { error?: string; errorCode?: string; retryable?: boolean; correlationId?: string }

const formatTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const readableName = (slug: string) => slug.replace(/-/g, ' ')
const buttonBase = { padding: '12px 22px', fontFamily: 'DM Sans', fontSize: 14, cursor: 'pointer', borderRadius: 2 } as const

function FailurePanel({ failure, slug }: { failure: Failure; slug: string }) {
  const router = useRouter()
  const [retrying, setRetrying]     = useState(false)
  const [retryError, setRetryError] = useState('')

  async function retry() {
    setRetrying(true)
    setRetryError('')
    try {
      const res  = await fetch('/api/xray/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }),
      })
      const data = await res.json()
      if (data.cached) { router.push(`/xray/${slug}`); return }
      if (data.jobId)  { window.location.assign(`/loading-analysis?jobId=${data.jobId}&slug=${slug}`); return }
      if (data.queued) { window.location.assign(`/loading-analysis?slug=${slug}`); return }
      setRetryError(data.error ?? 'Could not start again. Please try later.')
    } catch {
      setRetryError('Could not reach the server. Check your connection and try again.')
    }
    setRetrying(false)
  }

  return (
    <div role="alert" style={{ maxWidth: 600, margin: '72px auto', padding: '0 24px' }}>
      <h1 style={{ fontFamily: 'Fraunces', fontSize: 28, fontWeight: 700, letterSpacing: '-0.5px', lineHeight: 1.2, marginBottom: 14 }}>
        {ERROR_TITLES[failure.errorCode ?? ''] ?? 'Something went wrong'}
      </h1>
      <p style={{ fontSize: 15, lineHeight: 1.7, color: 'var(--charcoal)', marginBottom: 24 }}>
        {failure.error ?? 'The analysis stopped unexpectedly. Please try again.'}
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {(failure.retryable ?? true) && slug && (
          <button onClick={retry} disabled={retrying}
            style={{ ...buttonBase, background: 'var(--charcoal)', color: 'var(--cream)', border: 'none', fontWeight: 600 }}>
            {retrying ? 'Starting...' : 'Try again'}
          </button>
        )}
        <button onClick={() => router.push('/')}
          style={{ ...buttonBase, background: 'transparent', color: 'var(--charcoal)', border: '1px solid var(--border)' }}>
          Search another app
        </button>
      </div>
      {retryError && <p style={{ marginTop: 14, fontSize: 13, color: 'var(--red)' }}>{retryError}</p>}
      {failure.correlationId && (
        <p style={{ marginTop: 28, fontSize: 11, fontFamily: 'DM Mono', color: 'var(--muted)', wordBreak: 'break-all' }}>
          Reference: {failure.correlationId}
        </p>
      )}
    </div>
  )
}

function StepMarker({ state }: { state: 'done' | 'active' | 'pending' }) {
  const base = { width: 32, height: 32, flexShrink: 0, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 } as const
  if (state === 'done')    return <div style={{ ...base, background: 'var(--charcoal)', color: 'var(--cream)' }}>✓</div>
  if (state === 'pending') return <div style={{ ...base, border: '1px solid var(--border)' }} />
  return (
    <div style={{ ...base, border: '2px solid var(--red)' }}>
      <div style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--red)', animation: 'pd 1s infinite' }} />
    </div>
  )
}

export default function LoadingContent() {
  const router = useRouter()
  const params = useSearchParams()
  const jobId  = params.get('jobId')
  const slug   = params.get('slug') ?? ''

  const [progress, setProgress] = useState<Progress>({ status: 'pending', progress: 0, reviewCount: 0 })
  const [failure, setFailure]   = useState<Failure | null>(null)
  const [elapsed, setElapsed]   = useState(0)
  const [isOffline, setIsOffline] = useState(false)

  useEffect(() => {
    const timer = setInterval(() => setElapsed(s => s + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!jobId) return
    let stopped = false
    let missed  = 0
    let timer: ReturnType<typeof setTimeout>

    async function poll() {
      try {
        const res  = await fetch('/api/xray/poll', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }),
        })
        const data = await res.json()
        if (stopped) return
        if (data.status === 'failed') { setFailure(data); return }
        if (res.status === 404)       { setFailure({ errorCode: 'job_not_found', error: 'It may have expired. Please start it again.' }); return }
        if (!res.ok) throw new Error(data.error)
        if (data.status === 'queued') { router.replace(`/loading-analysis?slug=${slug}`); return }

        missed = 0
        setIsOffline(false)
        setProgress(data.status === 'completed' ? p => ({ ...p, status: 'completed', progress: 100, step: 'Report ready' }) : data)
        if (data.status === 'completed') {
          timer = setTimeout(() => router.push(`/xray/${slug}`), REDIRECT_DELAY_MS)
          return
        }
      } catch {
        if (stopped) return
        missed += 1
        if (missed >= MAX_MISSED_POLLS) setIsOffline(true)
      }
      timer = setTimeout(poll, POLL_INTERVAL_MS) // Next check only after this one answered.
    }

    poll()
    return () => { stopped = true; clearTimeout(timer) }
  }, [jobId, slug, router])

  if (failure) return <FailurePanel failure={failure} slug={slug} />
  if (!jobId && slug) return <QueuedPanel slug={slug} onFailure={setFailure} />
  if (!jobId)  return <FailurePanel failure={{ errorCode: 'job_not_found', error: 'This link is missing its analysis. Search for the app again.' }} slug={slug} />

  const activeStep = STATUS_TO_STEP[progress.status] ?? 0
  return (
    <div style={{ maxWidth: 620, margin: '72px auto', padding: '0 24px' }}>
      <h1 style={{ fontFamily: 'Fraunces', fontSize: 'clamp(30px, 7vw, 40px)', fontWeight: 900, letterSpacing: '-1.5px', marginBottom: 6 }}>
        Building the X-Ray
      </h1>
      <p style={{ color: 'var(--muted)', fontSize: 15, marginBottom: 28 }}>
        <strong style={{ color: 'var(--charcoal)', textTransform: 'capitalize' }}>{readableName(slug)}</strong> · {formatTime(elapsed)}
        {progress.reviewCount > 0 && ` · ${progress.reviewCount} reviews`}
      </p>

      <div role="progressbar" aria-label="Analysis progress" aria-valuenow={progress.progress} aria-valuemin={0} aria-valuemax={100}
        style={{ height: 4, background: 'rgba(8,3,3,0.08)', borderRadius: 2, marginBottom: 10 }}>
        <div style={{ height: '100%', width: `${progress.progress}%`, background: 'var(--red)', borderRadius: 2, transition: 'width 0.5s' }} />
      </div>
      <p aria-live="polite" style={{ fontSize: 13, color: 'var(--charcoal)', marginBottom: 32 }}>
        {progress.step ?? 'Starting'}{progress.isWaiting && '. Waiting a moment for AI capacity, then continuing.'}
      </p>

      <div style={{ borderTop: '1px solid var(--border)' }}>
        {STEPS.map((step, i) => {
          const state = i < activeStep ? 'done' : i === activeStep ? 'active' : 'pending'
          return (
            <div key={step.label} style={{ padding: '20px 0', borderBottom: '1px solid var(--border)', display: 'flex', gap: 18, alignItems: 'center', opacity: state === 'pending' ? 0.45 : 1 }}>
              <StepMarker state={state} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 2 }}>{step.label}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>{step.sub}</div>
              </div>
            </div>
          )
        })}
      </div>

      <p style={{ marginTop: 22, fontSize: 13, color: isOffline ? 'var(--red)' : 'var(--muted)', lineHeight: 1.6 }}>
        {isOffline
          ? 'We are having trouble reaching the server. Still trying.'
          : 'This usually takes a few minutes because every review is read. Keep this page open.'}
      </p>
    </div>
  )
}
