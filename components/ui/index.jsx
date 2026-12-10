'use client'

import { useState } from 'react'
import { STATUS_LABEL, formatDate, pct } from '@/lib/format'
import styles from './ui.module.css'

/** Provider logo from its website's favicon, with a monogram fallback. */
export function ApiLogo({ domain, name = '?', size = 32 }) {
  const [failed, setFailed] = useState(!domain)
  const radius = Math.round(size * 0.22)
  if (failed) {
    return (
      <span className={styles.monogram} style={{ width: size, height: size, borderRadius: radius, fontSize: size * 0.42 }} aria-hidden>
        {name.replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase()}
      </span>
    )
  }
  return (
    <span className={styles.logo} style={{ width: size, height: size, borderRadius: radius }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${size > 32 ? 128 : 64}`}
        alt=""
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </span>
  )
}

export function StatusDot({ status = 'unknown', pulse = false }) {
  return <span className={`dot dot-${status} ${pulse && status === 'operational' ? 'dot-pulse' : ''}`} aria-hidden />
}

const BADGE = { operational: 'badge-ok', degraded: 'badge-warn', down: 'badge-bad', maintenance: 'badge-info' }
export function StatusBadge({ status = 'unknown' }) {
  return (
    <span className={`badge ${BADGE[status] || ''}`}>
      <StatusDot status={status} />
      {STATUS_LABEL[status] || status}
    </span>
  )
}

/** One bar per day; color = worst status that day. */
export function UptimeBars({ days = [], height = 28, compact = false }) {
  return (
    <div className={styles.bars} style={{ height }} role="img" aria-label="Daily status for the last 30 days">
      {days.map((d) => (
        <span
          key={d.day}
          className={`${styles.bar} ${styles['bar_' + d.status] || ''}`}
          title={`${formatDate(d.day)} · ${d.status === 'nodata' ? 'No data' : `${STATUS_LABEL[d.status]} · ${pct(d.uptime)} up`}`}
          style={compact ? { borderRadius: 1 } : undefined}
        />
      ))}
    </div>
  )
}

export function Stat({ label, value, hint, tone }) {
  return (
    <div className={styles.stat}>
      <div className={styles.statLabel}>{label}</div>
      <div className={`${styles.statValue} tabular`} style={tone ? { color: `var(--${tone})` } : undefined}>{value}</div>
      {hint && <div className={styles.statHint}>{hint}</div>}
    </div>
  )
}

export function Skeleton({ w = '100%', h = 14, style }) {
  return <div className="skeleton" style={{ width: w, height: h, ...style }} />
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}

export function Icon({ name, size = 16, ...rest }) {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', ...rest }
  switch (name) {
    case 'search': return <svg {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    case 'external': return <svg {...p}><path d="M14 4h6v6" /><path d="M10 14 20 4" /><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></svg>
    case 'bookmark': return <svg {...p}><path d="M6 3h12v18l-6-4-6 4z" /></svg>
    case 'bookmark-filled': return <svg {...p} fill="currentColor"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
    case 'bell': return <svg {...p}><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
    case 'bell-filled': return <svg {...p} fill="currentColor"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" fill="none" /></svg>
    case 'arrow-right': return <svg {...p}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
    case 'arrow-left': return <svg {...p}><path d="M19 12H5" /><path d="m11 18-6-6 6-6" /></svg>
    case 'copy': return <svg {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>
    case 'check': return <svg {...p}><path d="M20 6 9 17l-5-5" /></svg>
    case 'x': return <svg {...p}><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
    case 'plus': return <svg {...p}><path d="M12 5v14" /><path d="M5 12h14" /></svg>
    case 'trash': return <svg {...p}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M6 6l1 14h10l1-14" /></svg>
    case 'grip': return <svg {...p}><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></svg>
    case 'sun': return <svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
    case 'moon': return <svg {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
    case 'menu': return <svg {...p}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
    case 'refresh': return <svg {...p}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
    case 'lock': return <svg {...p}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
    case 'activity': return <svg {...p}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>
    case 'git': return <svg {...p}><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="9" r="2.5" /><path d="M6 8.5v7" /><path d="M18 11.5c0 3-3 4.5-9.5 5" /></svg>
    case 'spark': return <svg {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></svg>
    case 'play': return <svg {...p}><path d="M7 4v16l13-8z" /></svg>
    case 'layers': return <svg {...p}><path d="m12 3 9 5-9 5-9-5z" /><path d="m3 13 9 5 9-5" /></svg>
    case 'star': return <svg {...p}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" /></svg>
    case 'star-filled': return <svg {...p} fill="currentColor"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" /></svg>
    case 'grid': return <svg {...p}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
    case 'logout': return <svg {...p}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>
    case 'shield': return <svg {...p}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /></svg>
    case 'mail': return <svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
    case 'book': return <svg {...p}><path d="M4 19.5V5a2 2 0 0 1 2-2h14v16H6.5A2.5 2.5 0 0 0 4 21.5v-2Z" /><path d="M8 7h8" /></svg>
    case 'code': return <svg {...p}><path d="m16 18 6-6-6-6" /><path d="m8 6-6 6 6 6" /></svg>
    default: return null
  }
}

/** Short label for a pricing model. */
export function PricingTag({ model }) {
  if (!model) return null
  const label = { free: 'Free', freemium: 'Free tier', paid: 'Paid', usage: 'Usage-based', enterprise: 'Enterprise' }[model] || model
  return <span className="badge">{label}</span>
}

/** Page numbers to show: first, last, current ±1, with gaps as null. */
function pageList(page, pages) {
  const set = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages))
  const sorted = [...set].sort((a, b) => a - b)
  const out = []
  for (let i = 0; i < sorted.length; i++) {
    if (i && sorted[i] - sorted[i - 1] > 1) out.push(null)
    out.push(sorted[i])
  }
  return out
}

export function Pagination({ page, pages, onChange, label = 'Pages' }) {
  if (!pages || pages <= 1) return null
  return (
    <nav className={styles.pager} aria-label={label}>
      <button className="btn btn-secondary btn-sm" onClick={() => onChange(page - 1)} disabled={page <= 1}>
        <Icon name="arrow-left" size={14} /> <span className={styles.pagerWord}>Previous</span>
      </button>
      <div className={styles.pagerNums}>
        {pageList(page, pages).map((p, i) => p == null
          ? <span key={`gap${i}`} className={styles.pagerGap} aria-hidden="true">…</span>
          : (
            <button
              key={p}
              className={`btn btn-sm ${p === page ? 'btn-primary' : 'btn-ghost'} ${styles.pagerNum}`}
              aria-current={p === page ? 'page' : undefined}
              aria-label={`Page ${p}`}
              onClick={() => onChange(p)}
            >{p}</button>
          ))}
      </div>
      <span className={styles.pagerCompact}>Page {page} of {pages}</span>
      <button className="btn btn-secondary btn-sm" onClick={() => onChange(page + 1)} disabled={page >= pages}>
        <span className={styles.pagerWord}>Next</span> <Icon name="arrow-right" size={14} />
      </button>
    </nav>
  )
}
