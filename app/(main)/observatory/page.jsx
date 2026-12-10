'use client'

import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import Link from 'next/link'
import { ApiLogo, StatusDot, UptimeBars, Icon, Skeleton, EmptyState, Pagination } from '@/components/ui'
import { timeAgo, formatDuration, pct, ms, STATUS_LABEL } from '@/lib/format'
import styles from './observatory.module.css'

const PAGE_SIZE = 15

const FILTERS = [
  ['all', 'All'],
  ['issues', 'Issues'],
  ['operational', 'Operational'],
  ['unknown', 'Not monitored'],
]

export default function ObservatoryPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [filter, setFilter] = useState('all')
  const [category, setCategory] = useState('all')
  const [q, setQ] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [page, setPage] = useState(1)
  const tableRef = useRef(null)

  const fetchData = useCallback(() => {
    return fetch('/api/observatory')
      .then((r) => r.json())
      .then((d) => { setData(d); setError(!!d.error) })
      .catch(() => setError(true))
      .finally(() => setRefreshing(false))
  }, [])

  useEffect(() => {
    fetchData()
    const t = setInterval(fetchData, 60_000)
    return () => clearInterval(t)
  }, [fetchData])

  function load() {
    setRefreshing(true)
    fetchData()
  }

  const categories = useMemo(() => {
    const m = new Map()
    for (const a of data?.apis || []) m.set(a.category, a.categoryLabel)
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [data])

  const rows = useMemo(() => {
    let list = data?.apis || []
    if (filter === 'issues') list = list.filter((a) => ['degraded', 'down', 'maintenance'].includes(a.status))
    else if (filter !== 'all') list = list.filter((a) => a.status === filter)
    if (category !== 'all') list = list.filter((a) => a.category === category)
    if (q.trim()) list = list.filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()))
    // Problems first, then most popular
    const rank = { down: 0, degraded: 1, maintenance: 2, operational: 3, unknown: 4 }
    return [...list].sort((a, b) => rank[a.status] - rank[b.status] || (a.popularity ?? 1e9) - (b.popularity ?? 1e9))
  }, [data, filter, category, q])

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const current = Math.min(page, pages) // a refresh or filter can shrink the list
  const visible = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  function goTo(p) {
    setPage(p)
    tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const s = data?.summary
  const issues = s ? s.degraded + s.down : 0
  const ongoing = data?.incidents?.filter((i) => !i.resolvedAt) || []

  return (
    <div className="page">
      <div className="container">
        <div className="page-header">
          <div>
            <h1>Observatory</h1>
            <p>Live health of every monitored API. Each one is probed directly and cross-checked with its official status page. Save any other API from the catalog to add it here.</p>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={load} disabled={refreshing}>
            <Icon name="refresh" size={14} /> {data?.lastCheckedAt ? `Checked ${timeAgo(data.lastCheckedAt)}` : 'Refresh'}
          </button>
        </div>

        <div className={`${styles.banner} ${issues ? styles.bannerWarn : ''}`}>
          {!s ? <Skeleton w={260} /> : (
            <>
              <StatusDot status={s.down ? 'down' : s.degraded ? 'degraded' : 'operational'} pulse />
              <strong>{issues === 0 ? 'All monitored APIs are operational' : `${issues} API${issues > 1 ? 's' : ''} with issues`}</strong>
              <span className="muted small">
                {s.operational} operational · {s.degraded} degraded · {s.down} down{s.unknown ? ` · ${s.unknown} not monitored` : ''}
                {s.medianLatency != null ? ` · median response ${ms(s.medianLatency)}` : ''}
              </span>
            </>
          )}
        </div>

        {ongoing.length > 0 && (
          <div className={`card ${styles.ongoing}`}>
            <div className="card-header"><span className="card-title">Ongoing incidents</span></div>
            {ongoing.map((i) => (
              <Link key={i.id} href={`/discover/${i.api.id}`} className={styles.incident}>
                <StatusDot status={i.status} />
                <div>
                  <div className="small"><strong>{i.api.name}</strong> · {i.title}</div>
                  <div className="tiny subtle">Started {timeAgo(i.startedAt)} · {formatDuration(i.startedAt)} so far</div>
                </div>
              </Link>
            ))}
          </div>
        )}

        <div className={styles.toolbar}>
          <div className={styles.filters} role="group" aria-label="Status filter">
            {FILTERS.map(([k, label]) => (
              <button key={k} className="chip" aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(1) }}>
                {label}
                {s && <span className="count">{k === 'all' ? s.total : k === 'issues' ? issues + s.maintenance : k === 'operational' ? s.operational : s.unknown}</span>}
              </button>
            ))}
          </div>
          <div className={styles.toolbarRight}>
            <select className="select" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }} aria-label="Category">
              <option value="all">All categories</option>
              {categories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <input className="input" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} placeholder="Filter by name" aria-label="Filter by name" />
          </div>
        </div>

        {error && !data?.apis?.length && <div className="notice notice-warn">Monitoring data is unavailable right now.</div>}

        <div className="card" ref={tableRef} style={{ scrollMarginTop: 80 }}>
          <div className={styles.headRow}>
            <span>API</span><span>Last 30 days</span><span className={styles.num}>Uptime</span><span className={styles.num}>Response</span><span>Status</span>
          </div>
          {!data ? (
            Array.from({ length: 8 }, (_, i) => (
              <div key={i} className={styles.row}><Skeleton w="60%" /><Skeleton h={22} /><Skeleton w={40} /><Skeleton w={40} /><Skeleton w={80} /></div>
            ))
          ) : rows.length === 0 ? (
            <EmptyState title="Nothing here">No APIs match these filters.</EmptyState>
          ) : visible.map((a) => (
            <Link key={a.id} href={`/discover/${a.id}`} className={styles.row}>
              <div className={styles.apiCell}>
                <ApiLogo domain={a.domain} name={a.name} size={28} />
                <div className={styles.apiName}>
                  <span>{a.name}</span>
                  <span className="tiny subtle">{a.categoryLabel}{a.hasStatusPage ? ' · status page' : ''}</span>
                </div>
              </div>
              <div className={styles.barsCell}><UptimeBars days={a.days} height={22} compact /></div>
              <div className={`${styles.num} ${styles.up} tabular small`}>{pct(a.uptime)}</div>
              <div className={`${styles.num} ${styles.lat} tabular small`}>{ms(a.latency)}</div>
              <div className={styles.statusCell}>
                <StatusDot status={a.status} />
                <span className="small">{STATUS_LABEL[a.status]}</span>
              </div>
            </Link>
          ))}
        </div>

        {rows.length > PAGE_SIZE && (
          <>
            <Pagination page={current} pages={pages} onChange={goTo} label="Observatory pages" />
            <p className="tiny subtle" style={{ textAlign: 'center', marginTop: 8 }}>
              Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, rows.length)} of {rows.length}
            </p>
          </>
        )}

        {data?.incidents?.length > 0 && (
          <div className={`card ${styles.history}`}>
            <div className="card-header"><span className="card-title">Incident history</span><span className="tiny subtle">Opened and resolved automatically</span></div>
            {data.incidents.map((i) => (
              <Link key={i.id} href={`/discover/${i.api.id}`} className={styles.incident}>
                <StatusDot status={i.resolvedAt ? 'operational' : i.status} />
                <div>
                  <div className="small"><strong>{i.api.name}</strong> · {i.title}</div>
                  <div className="tiny subtle">
                    {timeAgo(i.startedAt)} · {i.resolvedAt ? `resolved after ${formatDuration(i.startedAt, i.resolvedAt)}` : 'ongoing'}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
