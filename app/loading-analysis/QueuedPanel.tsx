'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

const CHECK_INTERVAL_MS = 15_000
const MAX_MISSED_CHECKS = 4

interface Props { slug: string; onFailure: (failure: { errorCode?: string; error?: string }) => void }

export default function QueuedPanel({ slug, onFailure }: Props) {
  const router = useRouter()
  const [place, setPlace]         = useState<{ ahead: number; wait: string } | null>(null)
  const [isOffline, setIsOffline] = useState(false)

  useEffect(() => {
    let stopped = false
    let missed  = 0
    let timer: ReturnType<typeof setTimeout>

    async function check() {
      try {
        const res  = await fetch('/api/xray/queue', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }),
        })
        const data = await res.json()
        if (stopped) return
        if (res.status === 404) { onFailure({ errorCode: 'job_not_found', error: 'It is not in the queue. Please start it again.' }); return }
        if (!res.ok) throw new Error(data.error)
        if (data.state === 'ready')  { router.push(`/xray/${slug}`); return }
        if (data.state === 'failed') { onFailure({ error: data.error ?? undefined }); return }
        if (data.state === 'running' && data.jobId) { router.replace(`/loading-analysis?jobId=${data.jobId}&slug=${slug}`); return }
        if (data.state === 'queued') setPlace(data)
        missed = 0
        setIsOffline(false)
      } catch {
        if (stopped) return
        missed += 1
        if (missed >= MAX_MISSED_CHECKS) setIsOffline(true)
      }
      timer = setTimeout(check, CHECK_INTERVAL_MS)
    }

    check()
    return () => { stopped = true; clearTimeout(timer) }
  }, [slug, router, onFailure])

  return (
    <div style={{ maxWidth: 620, margin: '72px auto', padding: '0 24px' }}>
      <h1 style={{ fontFamily: 'Fraunces', fontSize: 'clamp(30px, 7vw, 40px)', fontWeight: 900, letterSpacing: '-1.5px', marginBottom: 14 }}>
        Your report is queued
      </h1>
      <p aria-live="polite" style={{ fontSize: 18, lineHeight: 1.6, color: 'var(--charcoal)', marginBottom: 14 }}>
        <strong style={{ textTransform: 'capitalize' }}>{slug.replace(/-/g, ' ')}</strong>
        {place ? <> should be ready in <strong>{place.wait}</strong>.</> : ' is in the queue. Checking its place...'}
      </p>
      {place && place.ahead > 0 && (
        <p style={{ fontSize: 14, color: 'var(--muted)', marginBottom: 14 }}>
          {place.ahead} {place.ahead === 1 ? 'report is' : 'reports are'} ahead of yours.
        </p>
      )}
      <p style={{ fontSize: 14, lineHeight: 1.7, color: 'var(--muted)' }}>
        We can write a limited number of reports each day, and visitor requests go first.
        You can close this page: your place is saved, and this link will open the report once it is ready.
      </p>
      {isOffline && <p role="alert" style={{ marginTop: 18, fontSize: 13, color: 'var(--red)' }}>We are having trouble reaching the server. Still trying.</p>}
    </div>
  )
}
