// Several tables (jobs, xray_results.created_at, ...) use `timestamp without time zone`.
// Postgres stores UTC there but returns no offset, and `new Date()` would then read the
// value as local time. On a machine in India that made every new job look 5.5 hours old.
const HAS_OFFSET = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i

export function parseDbTimestamp(value: string | null | undefined): number {
  if (!value) return Number.NaN
  const iso = value.trim().replace(' ', 'T')
  return new Date(HAS_OFFSET.test(iso.slice(10)) ? iso : `${iso}Z`).getTime()
}
