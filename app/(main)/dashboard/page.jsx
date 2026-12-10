'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ApiLogo, Icon, Skeleton, EmptyState, Stat, StatusDot } from '@/components/ui'
import { timeAgo, pct, ms, STATUS_LABEL } from '@/lib/format'
import styles from './dashboard.module.css'

function AlertRow({ sub, onRemoved }) {
  const [alertOn, setAlertOn] = useState(sub.alertOn || [])
  const [channels, setChannels] = useState(sub.channels || ['email'])
  const [webhook, setWebhook] = useState(sub.webhook || '')
  const [msg, setMsg] = useState({ tone: '', text: '' })

  async function patch(data) {
    setMsg({ tone: '', text: 'Saving…' })
    const res = await fetch('/api/subscriptions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiSlug: sub.id, ...data }),
    })
    const d = await res.json().catch(() => ({}))
    setMsg(res.ok ? { tone: 'ok', text: 'Saved' } : { tone: 'bad', text: d.error || 'Could not save' })
    if (res.ok) setTimeout(() => setMsg({ tone: '', text: '' }), 1500)
    return res.ok
  }

  function toggle(list, setList, field, value) {
    const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
    setList(next)
    patch({ [field]: next })
  }

  async function remove() {
    const res = await fetch('/api/subscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiSlug: sub.id }) })
    if (res.ok) onRemoved(sub.id)
  }

  return (
    <div className={styles.alertRow}>
      <div className={styles.alertApi}>
        <ApiLogo domain={sub.domain} name={sub.name} size={28} />
        <div className={styles.cellText}>
          <Link href={`/discover/${sub.id}`} className={styles.name}>{sub.name}</Link>
          <span className="small"><StatusDot status={sub.status} /> {STATUS_LABEL[sub.status] || 'Unknown'}</span>
        </div>
      </div>
      <div className={styles.alertOpts}>
        <fieldset className={styles.optGroup}>
          <legend className="sr-only">Notify me about</legend>
          {[['downtime', 'Downtime'], ['breaking_change', 'Breaking changes']].map(([k, label]) => (
            <label key={k} className={styles.check}>
              <input type="checkbox" checked={alertOn.includes(k)} onChange={() => toggle(alertOn, setAlertOn, 'alertOn', k)} /> {label}
            </label>
          ))}
        </fieldset>
        <fieldset className={styles.optGroup}>
          <legend className="sr-only">Deliver by</legend>
          {[['email', 'Email'], ['webhook', 'Webhook']].map(([k, label]) => (
            <label key={k} className={styles.check}>
              <input type="checkbox" checked={channels.includes(k)} onChange={() => toggle(channels, setChannels, 'channels', k)} /> {label}
            </label>
          ))}
        </fieldset>
        {channels.includes('webhook') && (
          <form className={styles.webhook} onSubmit={(e) => { e.preventDefault(); patch({ webhook }) }}>
            <label htmlFor={`wh-${sub.id}`} className="sr-only">Webhook URL for {sub.name}</label>
            <input id={`wh-${sub.id}`} type="url" className="input" placeholder="https://hooks.slack.com/… or Discord / any https URL" value={webhook} onChange={(e) => setWebhook(e.target.value)} />
            <button className="btn btn-secondary btn-sm">Save</button>
          </form>
        )}
        {msg.text && <span className={`small ${msg.tone === 'bad' ? styles.bad : ''}`}>{msg.text}</span>}
      </div>
      <button className="btn btn-ghost btn-icon btn-sm" onClick={remove} aria-label={`Stop alerts for ${sub.name}`} title="Stop alerts">
        <Icon name="x" size={15} />
      </button>
    </div>
  )
}

function Activity({ items }) {
  if (!items.length) {
    return <p className={`small ${styles.pad}`}>No incidents or releases on your saved and alerted APIs in the last 14 days.</p>
  }
  return (
    <ul className={styles.feed}>
      {items.map((a) => (
        <li key={`${a.kind}-${a.id}`} className={styles.feedItem}>
          <span className={styles.feedIcon} data-kind={a.kind === 'incident' ? a.status : a.breaking ? 'breaking' : 'release'}>
            <Icon name={a.kind === 'incident' ? 'activity' : 'git'} size={14} />
          </span>
          <div className={styles.cellText}>
            <div className={styles.feedHead}>
              <Link href={`/discover/${a.apiSlug}`} className={styles.name}>{a.api}</Link>
              {a.kind === 'incident' ? (
                <span className={`badge ${a.resolvedAt ? '' : a.status === 'down' ? 'badge-bad' : 'badge-warn'}`}>{a.resolvedAt ? 'Resolved' : 'Ongoing'}</span>
              ) : a.breaking ? <span className="badge badge-bad">Breaking</span> : <span className="badge">Release</span>}
            </div>
            <p className={styles.feedText}>
              {a.kind === 'release' && a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="link">{a.title}</a> : a.title}
            </p>
          </div>
          <time className="small" dateTime={a.at}>{timeAgo(a.at)}</time>
        </li>
      ))}
    </ul>
  )
}

/** Email delivery preferences: morning summary and instant outage emails. */
function EmailSettings() {
  const [prefs, setPrefs] = useState(null)
  const [saving, setSaving] = useState(false)
  const deviceZone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : null

  useEffect(() => {
    fetch('/api/alert-settings').then((r) => r.json()).then((d) => {
      if (!d.signedIn) return
      // First visit: remember this device's timezone so 9:00 means 9:00 here
      if (!d.timezone && deviceZone) {
        fetch('/api/alert-settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ timezone: deviceZone }) })
          .then((r) => r.json()).then(setPrefs).catch(() => setPrefs(d))
      } else setPrefs(d)
    }).catch(() => {})
  }, [deviceZone])

  async function save(patch) {
    setSaving(true)
    setPrefs((p) => ({ ...p, ...patch }))
    const res = await fetch('/api/alert-settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
    if (res.ok) setPrefs(await res.json())
    setSaving(false)
  }

  if (!prefs) return <div className={styles.pad}><Skeleton h={44} /></div>
  return (
    <div className={styles.emailPrefs} aria-busy={saving}>
      <label className={styles.pref}>
        <input type="checkbox" checked={prefs.dailySummary} onChange={(e) => save({ dailySummary: e.target.checked })} />
        <span>
          <b>Morning summary</b> at 9:00 your time: one email covering the last 24 hours of the APIs below, sent only when something happened.
        </span>
      </label>
      <label className={styles.pref}>
        <input type="checkbox" checked={prefs.instantOutages} onChange={(e) => save({ instantOutages: e.target.checked })} />
        <span>
          <b>Instant outage email</b> when an API below has been fully down for 10 minutes. At most one per API every 6 hours; slowdowns stay in the summary.
        </span>
      </label>
      <p className="tiny subtle" style={{ margin: 0 }}>
        Timezone: {prefs.timezone || 'not set'}
        {deviceZone && prefs.timezone !== deviceZone && (
          <> · <button className="link tiny" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => save({ timezone: deviceZone })}>use {deviceZone}</button></>
        )}
        {' · '}Webhooks (Slack, Discord) get every alert right away.
      </p>
    </div>
  )
}

export default function DashboardPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/dashboard')
      .then(async (res) => ({ ok: res.ok, d: await res.json().catch(() => null) }))
      .catch(() => ({ ok: false, d: null }))
      .then(({ ok, d }) => (ok && d ? setData(d) : setError(d?.error || 'Could not load your dashboard.')))
  }, [])

  async function unsave(slug) {
    await fetch('/api/saved', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiSlug: slug }) })
    setData((d) => ({ ...d, saved: d.saved.filter((s) => s.id !== slug), counts: { ...d.counts, saved: d.counts.saved - 1 } }))
  }

  if (error) return <div className="page container"><div className="notice notice-bad">{error}</div></div>

  if (!data) {
    return (
      <div className="page container">
        <Skeleton w={220} h={28} />
        <div className={styles.stats} style={{ marginTop: 28 }}>{[0, 1, 2, 3].map((i) => <div key={i}><Skeleton h={40} /></div>)}</div>
        <div className={styles.layout}><Skeleton h={300} /><Skeleton h={300} /></div>
      </div>
    )
  }

  if (!data.authenticated) {
    return (
      <div className="page container">
        <EmptyState title="Sign in to see your dashboard" action={<Link className="btn btn-primary" href="/signin?callbackUrl=/dashboard">Sign in</Link>}>
          Save APIs, turn on alerts and keep your pipelines in one place.
        </EmptyState>
      </div>
    )
  }

  const first = (data.user?.name || '').split(' ')[0]

  return (
    <div className="page container">
      <header className="page-header">
        <div>
          <h1>{first ? `Hi, ${first}` : 'Dashboard'}</h1>
          <p>Everything you track in one place: status, releases and alert settings for your APIs.</p>
        </div>
        <div className={styles.headActions}>
          <Link className="btn btn-secondary" href="/compose"><Icon name="layers" size={15} /> New pipeline</Link>
          <Link className="btn btn-primary" href="/discover"><Icon name="search" size={15} /> Find APIs</Link>
        </div>
      </header>

      <div className={styles.stats}>
        <Stat label="Saved APIs" value={data.counts.saved} />
        <Stat label="Alerts on" value={data.subscriptions.length} />
        <Stat label="Pipelines" value={data.compositions.length} />
        <Stat label="Recent searches" value={data.counts.searches} />
      </div>

      <div className={styles.layout}>
        <div className={styles.main}>
          <section className="card">
            <div className="card-header">
              <span className="card-title">Activity, last 14 days</span>
              <Link href="/radar" className="small link">All releases</Link>
            </div>
            <Activity items={data.activity || []} />
          </section>

          <section className="card">
            <div className="card-header">
              <span className="card-title">Alerts</span>
              <span className="small">What to watch, per API</span>
            </div>
            <EmailSettings />
            {data.subscriptions.length ? (
              data.subscriptions.map((s) => (
                <AlertRow key={s.id} sub={s} onRemoved={(slug) => setData((d) => ({ ...d, subscriptions: d.subscriptions.filter((x) => x.id !== slug) }))} />
              ))
            ) : (
              <p className={`small ${styles.pad}`}>No alerts yet. Open any API and choose <b>Get alerts</b>.</p>
            )}
          </section>
        </div>

        <aside className={styles.side}>
          <section className="card">
            <div className="card-header"><span className="card-title">Saved APIs</span></div>
            {data.saved.length ? (
              <ul className={styles.list}>
                {data.saved.map((a) => (
                  <li key={a.id} className={styles.listItem}>
                    <ApiLogo domain={a.domain} name={a.name} size={24} />
                    <Link href={`/discover/${a.id}`} className={`${styles.name} truncate`}>{a.name}</Link>
                    <span className={`small tabular ${styles.meta}`}>{pct(a.uptime)} · {ms(a.latency)}</span>
                    <StatusDot status={a.status} />
                    <button className={`btn btn-ghost btn-icon btn-sm ${styles.unsave}`} onClick={() => unsave(a.id)} aria-label={`Remove ${a.name} from saved`}><Icon name="x" size={13} /></button>
                  </li>
                ))}
              </ul>
            ) : <p className={`small ${styles.pad}`}>Nothing saved yet. Use <b>Save</b> on any API page.</p>}
          </section>

          <section className="card">
            <div className="card-header"><span className="card-title">Pipelines</span><Link href="/compose" className="small link">Open Compose</Link></div>
            {data.compositions.length ? (
              <ul className={styles.list}>
                {data.compositions.map((c) => (
                  <li key={c.id} className={styles.listItem}>
                    <Icon name="layers" size={15} />
                    <Link href="/compose" className={`${styles.name} truncate`}>{c.name}</Link>
                    <span className={`small ${styles.meta}`}>{c.steps} steps · {timeAgo(c.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className={`small ${styles.pad}`}>Pipelines you save in Compose show up here.</p>}
          </section>

          <section className="card">
            <div className="card-header"><span className="card-title">Recent searches</span></div>
            {data.recentSearches.length ? (
              <ul className={styles.list}>
                {data.recentSearches.map((s, i) => (
                  <li key={i} className={styles.listItem}>
                    <Icon name="search" size={14} />
                    <Link href={`/discover?q=${encodeURIComponent(s.query)}`} className={`${styles.name} truncate`}>{s.query}</Link>
                    <span className={`small ${styles.meta}`}>{timeAgo(s.time)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className={`small ${styles.pad}`}>Your searches on Discover are listed here.</p>}
          </section>
        </aside>
      </div>
    </div>
  )
}
