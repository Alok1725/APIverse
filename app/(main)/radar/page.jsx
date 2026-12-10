'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ApiLogo, Icon, Skeleton, EmptyState, Stat } from '@/components/ui'
import { timeAgo, formatDate } from '@/lib/format'
import styles from './radar.module.css'

const TYPES = [
  ['all', 'All releases'],
  ['breaking', 'Breaking'],
  ['deprecation', 'Deprecations'],
  ['additive', 'Other releases'],
]

function dayLabel(date) {
  const d = new Date(date)
  const today = new Date()
  const y = new Date(); y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return formatDate(d, { weekday: 'long', month: 'short', day: 'numeric' })
}

function AlertForm() {
  const [email, setEmail] = useState('')
  const [type, setType] = useState('breaking')
  const [state, setState] = useState({ status: 'idle', msg: '' })

  async function submit(e) {
    e.preventDefault()
    setState({ status: 'sending', msg: '' })
    const res = await fetch('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, alertType: type, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return setState({ status: 'error', msg: d.error || 'Could not subscribe.' })
    setState({
      status: 'done',
      msg: d.confirmed
        ? 'You are already subscribed. Matching changes arrive in one email at 9:00 your time, only on days there are any.'
        : d.emailDelivery === false
          ? 'Saved. Email delivery is not switched on yet on this server, so the confirmation email will come once it is.'
          : 'Check your inbox: click the link in the confirmation email to start Radar emails. Nothing is sent until you confirm.',
    })
    setEmail('')
  }

  return (
    <div className="card card-pad">
      <div className={styles.sideTitle}><Icon name="bell" size={15} /> Email alerts</div>
      <p className="small" style={{ marginBottom: 14 }}>One email at 9:00 your time when breaking changes ship anywhere in the catalog, and nothing on quiet days. For alerts on specific APIs, open the API and turn on alerts.</p>
      <form onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="alert-email">Email</label>
          <input id="alert-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
        </div>
        <fieldset className={styles.radios}>
          <legend className="label">Send me</legend>
          {[['breaking', 'Breaking changes only'], ['deprecation', 'Deprecations only'], ['all', 'Breaking + deprecations, and a weekly digest']].map(([k, label]) => (
            <label key={k} className={styles.radio}>
              <input type="radio" name="type" value={k} checked={type === k} onChange={() => setType(k)} /> {label}
            </label>
          ))}
        </fieldset>
        <button className="btn btn-primary btn-block" disabled={state.status === 'sending'}>{state.status === 'sending' ? 'Subscribing…' : 'Subscribe'}</button>
        {state.msg && <p className={`small ${state.status === 'error' ? 'error-text' : ''}`} style={{ marginTop: 10 }}>{state.msg}</p>}
      </form>
    </div>
  )
}

export default function RadarPage() {
  const [type, setType] = useState('all')
  const [api, setApi] = useState('')
  const [apis, setApis] = useState([])
  // Entries are stored with the filter they were loaded for, so a filter change shows the loading state
  const [feed, setFeed] = useState({ key: null, entries: null })
  const key = `${type}|${api}`
  const entries = feed.key === key ? feed.entries : null
  const [meta, setMeta] = useState(null)
  const [cursor, setCursor] = useState(null)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    fetch('/api/discover?monitored=1&sort=name&size=200').then((r) => r.json()).then((d) => setApis((d.apis || []).map((a) => ({ id: a.id, name: a.name })))).catch(() => {})
  }, [])

  const query = useCallback((c) => {
    const p = new URLSearchParams({ limit: '30' })
    if (type !== 'all') p.set('type', type)
    if (api) p.set('api', api)
    if (c) p.set('cursor', c)
    return fetch(`/api/changelog?${p}`).then((r) => r.json())
  }, [type, api])

  useEffect(() => {
    query().then((d) => { setFeed({ key, entries: d.entries || [] }); setCursor(d.nextCursor); setMeta({ stats: d.stats, lastCheckedAt: d.lastCheckedAt }) })
      .catch(() => setFeed({ key, entries: [] }))
  }, [query, key])

  async function more() {
    setLoadingMore(true)
    const d = await query(cursor).catch(() => ({}))
    setFeed((f) => ({ ...f, entries: [...(f.entries || []), ...(d.entries || [])] }))
    setCursor(d.nextCursor)
    setLoadingMore(false)
  }

  const groups = useMemo(() => {
    const out = []
    for (const e of entries || []) {
      const label = dayLabel(e.date)
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] })
      out[out.length - 1].items.push(e)
    }
    return out
  }, [entries])

  return (
    <div className="page">
      <div className="container">
        <div className="page-header">
          <div>
            <h1>Radar</h1>
            <p>Every release of the official SDKs for APIs in the catalog, flagged when it breaks or deprecates something.</p>
          </div>
          {meta?.lastCheckedAt && <span className="small subtle">Feeds checked {timeAgo(meta.lastCheckedAt)}</span>}
        </div>

        <div className={styles.stats}>
          <Stat label="Releases, last 30 days" value={meta ? meta.stats?.last30d ?? '—' : <Skeleton w={40} h={24} />} />
          <Stat label="Breaking changes" value={meta ? meta.stats?.breaking30d ?? '—' : <Skeleton w={40} h={24} />} tone={meta?.stats?.breaking30d ? 'bad' : undefined} />
          <Stat label="Deprecations" value={meta ? meta.stats?.deprecations30d ?? '—' : <Skeleton w={40} h={24} />} tone={meta?.stats?.deprecations30d ? 'warn' : undefined} />
        </div>

        <div className={styles.layout}>
          <div>
            <div className={styles.toolbar}>
              <div className={styles.types} role="group" aria-label="Release type">
                {TYPES.map(([k, label]) => <button key={k} className="chip" aria-pressed={type === k} onClick={() => setType(k)}>{label}</button>)}
              </div>
              <select className="select" style={{ width: 200 }} value={api} onChange={(e) => setApi(e.target.value)} aria-label="Filter by API">
                <option value="">All APIs</option>
                {apis.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>

            {!entries ? (
              <div className="stack gap-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={72} />)}</div>
            ) : entries.length === 0 ? (
              <EmptyState title="No releases match">Try another filter. New releases appear here within six hours of being published.</EmptyState>
            ) : (
              <>
                {groups.map((g) => (
                  <section key={g.label} className={styles.group}>
                    <h2 className={styles.groupLabel}>{g.label}</h2>
                    <div className="card">
                      {g.items.map((e) => (
                        <article key={e.id} className={styles.entry}>
                          <Link href={`/discover/${e.apiSlug}`} aria-label={e.api}><ApiLogo domain={e.domain} name={e.api} size={32} /></Link>
                          <div className={styles.entryBody}>
                            <div className={styles.entryHead}>
                              <Link href={`/discover/${e.apiSlug}`} className={styles.apiName}>{e.api}</Link>
                              <code className={styles.version}>{e.version}</code>
                              {e.type === 'breaking' && <span className="badge badge-bad">Breaking</span>}
                              {e.type === 'deprecation' && <span className="badge badge-warn">Deprecation</span>}
                            </div>
                            <p className={styles.summary}>{e.summary}</p>
                            <div className={styles.entryFoot}>
                              {e.aiSummary && <span className="tiny subtle">AI summary</span>}
                              {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="tiny link">Release notes <Icon name="external" size={11} style={{ display: 'inline' }} /></a>}
                            </div>
                          </div>
                          <time className="tiny subtle" dateTime={e.date}>{new Date(e.date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
                {cursor && (
                  <div style={{ textAlign: 'center', marginTop: 8 }}>
                    <button className="btn btn-secondary" onClick={more} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load older releases'}</button>
                  </div>
                )}
              </>
            )}
          </div>

          <aside className={styles.side}>
            <AlertForm />
            <div className="card card-pad">
              <div className={styles.sideTitle}>How releases are classified</div>
              <ul className={styles.legend}>
                <li><span className="badge badge-bad">Breaking</span> a new major version, or release notes that explicitly announce breaking changes</li>
                <li><span className="badge badge-warn">Deprecation</span> release notes that deprecate or sunset something</li>
                <li><span className="badge">Release</span> anything else: features and fixes</li>
              </ul>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
