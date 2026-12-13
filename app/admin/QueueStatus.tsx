'use client'
import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'

interface QueueRow {
  id: string; source: string; status: string; attempts: number; not_before: string | null; last_error: string | null
  created_at: string; started_at: string | null; finished_at: string | null; companies: { name: string; slug: string } | null
}
interface UsageRow { day: string; model: string; source: string; calls: number; input_tokens: number; output_tokens: number }
interface Status { caps: { total: number; library: number }; queue: QueueRow[]; usage: UsageRow[] }

const STATUSES = ['running', 'queued', 'failed', 'done']
const cell: CSSProperties = { padding: '8px 12px 8px 0', borderBottom: '1px solid var(--border)', textAlign: 'left', fontSize: 13, verticalAlign: 'top' }
const when = (value: string | null) => value
  ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : ''

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div style={{ overflowX: 'auto', marginBottom: 36 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{head.map(h => <th key={h} style={{ ...cell, color: 'var(--muted)', fontWeight: 500 }}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export default function QueueStatus() {
  const [secret, setSecret] = useState('') // Kept in memory only, so it is gone when the tab closes.
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError]   = useState('')

  async function load(event?: FormEvent) {
    event?.preventDefault()
    setError('')
    try {
      const res  = await fetch('/api/queue', { headers: { Authorization: `Bearer ${secret}` } })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setStatus(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the queue.')
    }
  }

  const rows = status ? [...status.queue].sort((a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)) : []
  return (
    <main style={{ maxWidth: 1000, margin: '0 auto', padding: '48px 24px', color: 'var(--charcoal)' }}>
      <h1 style={{ fontFamily: 'Fraunces', fontSize: 32, fontWeight: 900, marginBottom: 20 }}>Queue status</h1>
      <form onSubmit={load} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 28 }}>
        <label style={{ fontSize: 13 }}>Admin secret{' '}
          <input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="off"
            style={{ padding: 10, border: '1px solid var(--border)', marginLeft: 8 }} />
        </label>
        <button type="submit" disabled={!secret} style={{ padding: '10px 18px', background: 'var(--charcoal)', color: 'var(--cream)', border: 'none', cursor: 'pointer' }}>
          {status ? 'Refresh' : 'Show'}
        </button>
      </form>
      {error && <p role="alert" style={{ color: 'var(--red)', marginBottom: 20 }}>{error}</p>}
      {status && (
        <>
          <p style={{ fontSize: 14, marginBottom: 20 }}>
            {STATUSES.map(s => `${s}: ${rows.filter(r => r.status === s).length}`).join(' · ')} · limit {status.caps.total} a day, {status.caps.library} for the library
          </p>
          <Table head={['App', 'For', 'Status', 'Tries', 'Added', 'Started', 'Finished', 'Note']}>
            {rows.map(r => (
              <tr key={r.id}>
                <td style={cell}>{r.companies ? <a href={`/xray/${r.companies.slug}`}>{r.companies.name}</a> : 'Unknown'}</td>
                <td style={cell}>{r.source}</td><td style={cell}>{r.status}</td><td style={cell}>{r.attempts}</td>
                <td style={cell}>{when(r.created_at)}</td><td style={cell}>{when(r.started_at)}</td><td style={cell}>{when(r.finished_at)}</td>
                <td style={cell}>{r.last_error ?? (r.status === 'queued' && r.not_before ? `waiting until ${when(r.not_before)}` : '')}</td>
              </tr>
            ))}
          </Table>
          <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 8 }}>AI tokens per day</h2>
          <Table head={['Day', 'Model', 'For', 'Calls', 'Input', 'Output']}>
            {status.usage.map(u => (
              <tr key={u.day + u.model + u.source}>
                <td style={cell}>{u.day}</td><td style={cell}>{u.model}</td><td style={cell}>{u.source}</td>
                <td style={cell}>{u.calls}</td><td style={cell}>{u.input_tokens.toLocaleString('en-IN')}</td><td style={cell}>{u.output_tokens.toLocaleString('en-IN')}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </main>
  )
}
