'use client'

import { useState, use, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ApiLogo, StatusBadge, StatusDot, UptimeBars, Stat, Icon, Skeleton, EmptyState, PricingTag } from '@/components/ui'
import { timeAgo, formatDate, formatDuration, pct, ms, STATUS_LABEL } from '@/lib/format'
import { joinUrl } from '@/lib/composeCode'
import styles from './detail.module.css'

const TABS = ['Overview', 'Health', 'Releases', 'Endpoints', 'Reviews']
const LANGS = [['javascript', 'JavaScript'], ['python', 'Python'], ['curl', 'cURL'], ['go', 'Go']]

/** Whole days from now until a date (negative if past). */
function daysUntil(date) {
  return Math.round((new Date(date).getTime() - Date.now()) / 86400000)
}

function useJson(url) {
  const [state, setState] = useState({ data: null, loading: !!url, error: null })
  const fetchData = useCallback(() => {
    if (!url) return
    fetch(url)
      .then(async (r) => ({ ok: r.ok, body: await r.json() }))
      .then(({ ok, body }) => setState({ data: body, loading: false, error: ok ? null : body.error || 'Request failed' }))
      .catch(() => setState({ data: null, loading: false, error: 'Network error' }))
  }, [url])
  useEffect(() => { fetchData() }, [fetchData])
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }))
    fetchData()
  }, [fetchData])
  return { ...state, reload }
}

function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false)
  return (
    <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}>
      <Icon name={done ? 'check' : 'copy'} size={14} /> {done ? 'Copied' : label}
    </button>
  )
}

/* ------------------------------------------------------------------ Overview */

function Overview({ api }) {
  const pricing = api.pricing || {}
  return (
    <div className={styles.overview}>
      <section>
        <h2 className={styles.h2}>About</h2>
        <p className={styles.prose}>{api.longDescription || api.description}</p>
      </section>

      {api.features?.length > 0 && (
        <section>
          <h2 className={styles.h2}>Capabilities</h2>
          <ul className={styles.features}>
            {api.features.map((f) => <li key={f}><Icon name="check" size={14} />{f}</li>)}
          </ul>
        </section>
      )}

      <section>
        <h2 className={styles.h2}>Pricing</h2>
        <div className={styles.pricing}>
          <PricingTag model={pricing.model} />
          <span className="muted small">{pricing.description || 'See the provider’s pricing page.'}</span>
        </div>
        {pricing.tiers?.length > 0 && (
          <div className={styles.tiers}>
            {pricing.tiers.map((t) => (
              <div key={t.name} className={`card ${styles.tier}`}>
                <div className={styles.tierName}>{t.name}</div>
                <div className={styles.tierPrice}>{t.price === 0 ? 'Free' : typeof t.price === 'number' ? `$${t.price}/mo` : t.price}</div>
                {t.features?.length > 0 && <ul>{t.features.map((f) => <li key={f}>{f}</li>)}</ul>}
              </div>
            ))}
          </div>
        )}
      </section>

      {api.baseUrl && (
        <section>
          <h2 className={styles.h2}>Base URL</h2>
          <div className={styles.baseUrl}>
            <code>{api.baseUrl}</code>
            <CopyButton text={api.baseUrl} />
          </div>
        </section>
      )}

      {api.tags?.length > 0 && (
        <section>
          <h2 className={styles.h2}>Tags</h2>
          <div className="row gap-2" style={{ flexWrap: 'wrap' }}>
            {api.tags.map((t) => <Link key={t} href={`/discover?q=${encodeURIComponent(t)}`} className="badge">{t}</Link>)}
          </div>
        </section>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Health */

function TimingBar({ log }) {
  const parts = [
    ['DNS', log.dnsMs, 'var(--text-3)'],
    ['Connect', log.connectMs, 'var(--info)'],
    ['TLS', log.tlsMs, 'var(--warn)'],
    ['First byte', log.ttfbMs, 'var(--ok)'],
  ].filter(([, v]) => v != null)
  const total = parts.reduce((s, [, v]) => s + v, 0) || 1
  return (
    <div>
      <div className={styles.timing}>
        {parts.map(([k, v, c]) => <span key={k} style={{ width: `${(v / total) * 100}%`, background: c }} title={`${k}: ${v} ms`} />)}
      </div>
      <div className={styles.timingLegend}>
        {parts.map(([k, v, c]) => (
          <span key={k}><i style={{ background: c }} />{k} <b className="tabular">{v} ms</b></span>
        ))}
      </div>
    </div>
  )
}

function Health({ slug, monitored }) {
  const { data, loading, error } = useJson(`/api/health?apiId=${slug}`)
  if (loading) return <div className="stack gap-4"><Skeleton h={28} /><Skeleton h={120} /></div>
  if (error || !data) return <div className="notice notice-warn">Health data is unavailable right now.</div>
  if (!data.lastCheckedAt) {
    return (
      monitored ? (
        <EmptyState title="Not monitored yet">
          This API is waiting for its first check. It has no public endpoint or status page the monitor can read yet.
        </EmptyState>
      ) : (
        <EmptyState title="Not monitored">
          This API is not health-checked yet. Save it or turn on alerts and the monitor starts checking it every 15 minutes.
        </EmptyState>
      )
    )
  }
  const latest = data.recent.find((r) => r.ttfbMs != null)
  const covered = data.days.filter((d) => d.status !== 'nodata').length

  return (
    <div className="stack gap-6">
      <div className={`card card-pad`}>
        <div className={styles.healthHead}>
          <div>
            <div className="row gap-2"><StatusDot status={data.status} pulse /><strong>{STATUS_LABEL[data.status]}</strong></div>
            <div className="tiny subtle" style={{ marginTop: 4 }}>
              Checked {timeAgo(data.lastCheckedAt)}
              {data.lastStatusChangeAt && ` · in this state since ${timeAgo(data.lastStatusChangeAt)}`}
            </div>
          </div>
          {data.providerStatus && <div className={`tiny muted ${styles.providerStatus}`}>Provider: {data.providerStatus}</div>}
        </div>
        <UptimeBars days={data.days} height={34} />
        <div className={styles.barsLegend}>
          <span>30 days ago</span>
          <span>{covered < 30 ? `Monitoring started ${covered} day${covered === 1 ? '' : 's'} ago` : `${pct(data.uptime30d)} uptime`}</span>
          <span>Today</span>
        </div>
      </div>

      <div className={styles.statGrid}>
        <div className="card card-pad"><Stat label="Uptime, 30 days" value={pct(data.uptime30d)} /></div>
        <div className="card card-pad"><Stat label="Uptime, 90 days" value={pct(data.uptime90d)} /></div>
        <div className="card card-pad"><Stat label="Avg response, 24 h" value={ms(data.avgLatency)} /></div>
        <div className="card card-pad"><Stat label="p95 response, 24 h" value={ms(data.p95Latency)} /></div>
      </div>

      {latest && (
        <div className="card card-pad">
          <div className={styles.sectionTitle}>Latest request timing</div>
          <TimingBar log={latest} />
        </div>
      )}

      <div className="card">
        <div className="card-header"><span className="card-title">Incidents</span><span className="tiny subtle">Opened and closed automatically</span></div>
        {data.incidents.length === 0 ? (
          <div className="empty" style={{ padding: 28 }}><p style={{ margin: 0 }}>No incidents recorded.</p></div>
        ) : (
          <ul className={styles.incidents}>
            {data.incidents.map((i) => (
              <li key={i.id}>
                <StatusDot status={i.resolvedAt ? 'operational' : i.status.toLowerCase()} />
                <div className={styles.incidentBody}>
                  <div className="small">{i.title}</div>
                  <div className="tiny subtle">
                    {formatDate(i.startedAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    {' · '}{i.resolvedAt ? `resolved after ${formatDuration(i.startedAt, i.resolvedAt)}` : `ongoing for ${formatDuration(i.startedAt)}`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <div className="card-header"><span className="card-title">Recent checks</span></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Time</th><th>Status</th><th>HTTP</th><th>Response</th><th>Source</th></tr></thead>
            <tbody>
              {data.recent.slice(0, 12).map((r) => (
                <tr key={r.checkedAt}>
                  <td className="tabular small">{new Date(r.checkedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                  <td><span className="row gap-2 small"><StatusDot status={r.status.toLowerCase()} />{STATUS_LABEL[r.status.toLowerCase()]}</span></td>
                  <td className="tabular small">{r.statusCode ?? (r.errorMsg ? <span className="error-text">{r.errorMsg}</span> : '—')}</td>
                  <td className="tabular small">{ms(r.latency)}</td>
                  <td className="small subtle">{r.source === 'combined' ? 'Probe + status page' : r.source === 'statuspage' ? 'Status page' : 'Probe'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className={styles.sources}>
        {data.sources.probe && <div><span className="subtle">Probed URL</span><code>{data.sources.probe}</code></div>}
        {data.sources.statusPage && <div><span className="subtle">Status page</span><a className="link" href={data.sources.statusPage} target="_blank" rel="noreferrer">{data.sources.statusPage.replace(/^https?:\/\//, '')}</a></div>}
        {data.ssl && (
          <div>
            <span className="subtle">TLS certificate</span>
            <span>Expires {formatDate(data.ssl.expiresAt)} ({daysUntil(data.ssl.expiresAt)} days){data.ssl.issuer ? ` · ${data.ssl.issuer}` : ''}</span>
          </div>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Releases */

const TYPE_BADGE = { breaking: ['badge-bad', 'Breaking'], deprecation: ['badge-warn', 'Deprecation'], additive: ['', 'Release'] }

function Releases({ slug }) {
  const { data, loading } = useJson(`/api/changelog?api=${slug}&limit=25`)
  if (loading) return <div className="stack gap-3"><Skeleton h={60} /><Skeleton h={60} /></div>
  const entries = data?.entries || []
  if (!entries.length) return <EmptyState title="No releases tracked">This API has no public release feed the monitor follows yet.</EmptyState>
  return (
    <ol className={styles.releases}>
      {entries.map((e) => (
        <li key={e.id}>
          <div className={styles.releaseHead}>
            <code className={styles.version}>{e.version}</code>
            {e.type !== 'additive' && <span className={`badge ${TYPE_BADGE[e.type][0]}`}>{TYPE_BADGE[e.type][1]}</span>}
            <span className="tiny subtle">{formatDate(e.date)}</span>
            {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="tiny link" style={{ marginLeft: 'auto' }}>Release notes</a>}
          </div>
          <p className="small">{e.summary}</p>
          {e.aiSummary && <span className="tiny subtle">AI summary of the release notes</span>}
        </li>
      ))}
    </ol>
  )
}

/* ------------------------------------------------------------------ Endpoints */

function Endpoints({ slug, baseUrl }) {
  const tryable = baseUrl && !/YOUR_|<|>/.test(baseUrl)
  const { data, loading } = useJson(`/api/endpoints?apiId=${slug}`)
  const [lang, setLang] = useState('javascript')
  if (loading) return <div className="stack gap-3"><Skeleton h={44} /><Skeleton h={44} /><Skeleton h={44} /></div>
  const endpoints = data?.endpoints || []
  if (!endpoints.length) return <EmptyState title="No endpoints listed">Check the provider’s documentation for the full reference.</EmptyState>
  const snippets = data.codeSnippets || {}
  return (
    <div className="stack gap-6">
      {(data.source === 'db' || data.source === 'spec') && (
        <p className="small muted" style={{ margin: 0 }}>From the provider’s published OpenAPI specification{data.total > endpoints.length ? `: first ${endpoints.length} of ${data.total} endpoints` : ''}.</p>
      )}
      {data.source !== 'db' && data.source !== 'spec' && (
        <div className="notice">
          <Icon name="spark" size={16} />
          <span>These endpoints were extracted by AI from public documentation. Verify them against the official reference before relying on them.</span>
        </div>
      )}
      <div className="card">
        {endpoints.map((ep, i) => (
          <div key={i} className={styles.endpoint}>
            <span className={`${styles.method} ${styles['m' + ep.method]}`}>{ep.method}</span>
            <code className={styles.path}>{ep.path}</code>
            <span className="small muted">{ep.desc}</span>
            {tryable && (
              <Link className={`btn btn-ghost btn-sm ${styles.try}`} href={`/playground?method=${ep.method}&url=${encodeURIComponent(joinUrl(baseUrl, ep.path))}`}>
                Try <Icon name="arrow-right" size={13} />
              </Link>
            )}
          </div>
        ))}
      </div>
      {Object.keys(snippets).length > 0 && (
        <div className="card">
          <div className="card-header">
            <div className="tabs" role="tablist" style={{ border: 0 }}>
              {LANGS.filter(([k]) => snippets[k]).map(([k, label]) => (
                <button key={k} role="tab" className="tab" aria-selected={lang === k} onClick={() => setLang(k)}>{label}</button>
              ))}
            </div>
            {snippets[lang] && <CopyButton text={snippets[lang]} />}
          </div>
          <pre className="code-block" style={{ border: 0, borderRadius: 0 }}>{snippets[lang] || 'No example for this language.'}</pre>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Reviews */

function Stars({ value, onChange, size = 16 }) {
  return (
    <div className="row gap-1" role={onChange ? 'radiogroup' : undefined} aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={styles.star}
          style={{ color: n <= value ? 'var(--warn)' : 'var(--border-strong)', cursor: onChange ? 'pointer' : 'default' }}
          onClick={onChange ? () => onChange(n) : undefined}
          disabled={!onChange}
          aria-label={`${n} star${n > 1 ? 's' : ''}`}
        >
          <Icon name="star-filled" size={size} />
        </button>
      ))}
    </div>
  )
}

function Reviews({ slug, signedIn }) {
  const { data, loading, reload } = useJson(`/api/reviews?apiId=${slug}`)
  const [form, setForm] = useState({ rating: 0, title: '', body: '' })
  const [state, setState] = useState({ sending: false, error: '' })

  async function submit(e) {
    e.preventDefault()
    if (!form.rating) return setState({ sending: false, error: 'Choose a rating.' })
    if (form.body.trim().length < 20) return setState({ sending: false, error: 'Write at least a couple of sentences.' })
    setState({ sending: true, error: '' })
    const res = await fetch('/api/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiId: slug, ...form }) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return setState({ sending: false, error: d.error || 'Could not post review.' })
    setForm({ rating: 0, title: '', body: '' })
    setState({ sending: false, error: '' })
    reload()
  }

  const reviews = data?.reviews || []
  return (
    <div className={styles.reviewsLayout}>
      <div>
        {loading ? <Skeleton h={80} /> : reviews.length === 0 ? (
          <EmptyState title="No reviews yet">Be the first to share how working with this API went.</EmptyState>
        ) : (
          <>
            <div className={styles.reviewSummary}>
              <span className={styles.reviewAvg}>{data.avgRating}</span>
              <Stars value={Math.round(data.avgRating)} />
              <span className="small subtle">{data.totalCount} review{data.totalCount === 1 ? '' : 's'}</span>
            </div>
            <ul className={styles.reviewList}>
              {reviews.map((r) => (
                <li key={r.id}>
                  <div className="row gap-2"><Stars value={r.rating} size={13} /><span className="tiny subtle">{r.user?.name || 'Developer'} · {formatDate(r.createdAt)}</span></div>
                  {r.title && <div className={styles.reviewTitle}>{r.title}</div>}
                  <p className="small">{r.body}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="card card-pad">
        <div className={styles.sectionTitle}>Write a review</div>
        {signedIn ? (
          <form onSubmit={submit}>
            <div className="field"><Stars value={form.rating} onChange={(n) => setForm({ ...form, rating: n })} size={22} /></div>
            <div className="field">
              <label className="label" htmlFor="rt">Title</label>
              <input id="rt" className="input" maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Summary in a few words" />
            </div>
            <div className="field">
              <label className="label" htmlFor="rb">Your experience</label>
              <textarea id="rb" className="textarea" rows={5} maxLength={2000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Docs, reliability, support, pricing…" />
            </div>
            {state.error && <p className="error-text" style={{ marginBottom: 12 }}>{state.error}</p>}
            <button className="btn btn-primary btn-block" disabled={state.sending}>{state.sending ? 'Posting…' : 'Post review'}</button>
          </form>
        ) : (
          <div className="small muted">
            <p style={{ marginBottom: 12 }}>Sign in to review this API.</p>
            <Link href={`/signin?callbackUrl=/discover/${slug}`} className="btn btn-secondary btn-block">Sign in</Link>
          </div>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Page */

export default function ApiDetailPage({ params }) {
  const { apiId } = use(params)
  const router = useRouter()
  const { data, loading, error } = useJson(`/api/apis/${apiId}`)
  const [tab, setTab] = useState('Overview')
  // Local changes (save / alerts) layered over what the server said
  const [viewerChanges, setViewerChanges] = useState({})
  const viewer = data?.viewer ? { ...data.viewer, ...viewerChanges } : null
  const [toast, setToast] = useState('')

  async function toggle(kind) {
    if (!viewer?.signedIn) return router.push(`/signin?callbackUrl=/discover/${apiId}`)
    const url = kind === 'save' ? '/api/saved' : '/api/subscriptions'
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiSlug: api.slug, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }) })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return flash(d.error || 'Something went wrong')
    if (kind === 'save') { setViewerChanges((v) => ({ ...v, saved: d.saved })); flash(d.saved ? 'Saved to your dashboard' : 'Removed from saved') }
    else { setViewerChanges((v) => ({ ...v, subscribed: d.subscribed })); flash(d.subscribed ? 'Following: it appears in your 9:00 summary' : 'Alerts off') }
  }
  function flash(msg) { setToast(msg); setTimeout(() => setToast(''), 2500) }

  if (loading) {
    return <div className="page"><div className="container stack gap-4"><Skeleton w={120} /><Skeleton w="40%" h={36} /><Skeleton h={200} /></div></div>
  }
  if (error || !data?.api) {
    return (
      <div className="page"><div className="container">
        <EmptyState title="API not found" action={<Link href="/discover" className="btn btn-secondary btn-sm">Back to Discover</Link>}>
          {error === 'API not found' ? 'There is no API with this name in the catalog.' : 'The catalog could not be loaded. Try again shortly.'}
        </EmptyState>
      </div></div>
    )
  }

  const api = data.api
  const status = api.currentStatus.toLowerCase()

  return (
    <div className="page">
      <div className="container">
        <Link href="/discover" className={styles.back}><Icon name="arrow-left" size={14} /> Discover</Link>

        <header className={styles.header}>
          <ApiLogo domain={api.domain} name={api.name} size={56} />
          <div className={styles.headerText}>
            <div className="row gap-3" style={{ flexWrap: 'wrap' }}>
              <h1>{api.name}</h1>
              <StatusBadge status={status} />
            </div>
            <p>{api.description}</p>
            <div className={styles.headerMeta}>
              <span className="badge">{api.categoryLabel}</span>
              {api.websiteUrl && <a href={api.websiteUrl} target="_blank" rel="noreferrer">Website <Icon name="external" size={12} /></a>}
              {api.docsUrl && <a href={api.docsUrl} target="_blank" rel="noreferrer">Docs <Icon name="external" size={12} /></a>}
              {api.statusPageUrl && <a href={api.statusPageUrl} target="_blank" rel="noreferrer">Status page <Icon name="external" size={12} /></a>}
            </div>
          </div>
          <div className={styles.headerActions}>
            <button className="btn btn-secondary" aria-pressed={!!viewer?.saved} onClick={() => toggle('save')}>
              <Icon name={viewer?.saved ? 'bookmark-filled' : 'bookmark'} size={15} /> {viewer?.saved ? 'Saved' : 'Save'}
            </button>
            <button className={`btn ${viewer?.subscribed ? 'btn-secondary' : 'btn-primary'}`} aria-pressed={!!viewer?.subscribed} onClick={() => toggle('alerts')}>
              <Icon name={viewer?.subscribed ? 'bell-filled' : 'bell'} size={15} /> {viewer?.subscribed ? 'Alerts on' : 'Get alerts'}
            </button>
          </div>
        </header>

        <div className={styles.quick}>
          <Stat label="Status" value={<span className="row gap-2" style={{ fontSize: 15 }}><StatusDot status={status} />{STATUS_LABEL[status]}</span>} hint={api.lastCheckedAt ? `checked ${timeAgo(api.lastCheckedAt)}` : 'awaiting first check'} />
          <Stat label="Uptime, 30 days" value={pct(api.uptime30d)} />
          <Stat label="Avg response" value={ms(api.avgLatency)} hint={api.p95Latency ? `p95 ${ms(api.p95Latency)}` : null} />
          <Stat label="Releases tracked" value={api._count?.changelogs ?? 0} />
          <Stat label="Rating" value={api.rating != null ? `${api.rating} / 5` : '—'} hint={api.reviewCount ? `${api.reviewCount} review${api.reviewCount > 1 ? 's' : ''}` : 'no reviews yet'} />
        </div>

        <div className="tabs" role="tablist" style={{ marginBottom: 24 }}>
          {TABS.map((t) => <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}
        </div>

        {tab === 'Overview' && <Overview api={api} />}
        {tab === 'Health' && <Health slug={api.slug} monitored={api.monitored !== false} />}
        {tab === 'Releases' && <Releases slug={api.slug} />}
        {tab === 'Endpoints' && <Endpoints slug={api.slug} baseUrl={api.baseUrl} />}
        {tab === 'Reviews' && <Reviews slug={api.slug} signedIn={!!viewer?.signedIn} />}
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}
