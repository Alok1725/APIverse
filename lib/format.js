/** Formatting helpers shared by client components. */

export function timeAgo(date) {
  if (!date) return null
  const s = Math.round((Date.now() - new Date(date).getTime()) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} d ago`
  return new Date(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatDate(date, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return date ? new Date(date).toLocaleDateString(undefined, opts) : '—'
}

export function formatDuration(from, to = new Date()) {
  const mins = Math.max(1, Math.round((new Date(to) - new Date(from)) / 60000))
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  if (h < 48) return `${h} h ${mins % 60} min`
  return `${Math.round(h / 24)} days`
}

export const pct = (v, digits = 2) => (v == null ? '—' : `${Number(v).toFixed(v === 100 ? 0 : digits)}%`)
export const ms = (v) => (v == null ? '—' : `${Math.round(v)} ms`)

export const STATUS_LABEL = {
  operational: 'Operational',
  degraded: 'Degraded',
  down: 'Down',
  maintenance: 'Maintenance',
  unknown: 'Not monitored',
  nodata: 'No data',
}
