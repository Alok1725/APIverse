'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ApiLogo, StatusDot, Icon, Skeleton } from '@/components/ui'
import { timeAgo, pct, ms, STATUS_LABEL } from '@/lib/format'
import styles from './page.module.css'

const HOW = [
  {
    icon: 'activity',
    title: 'Health checks every 15 minutes',
    text: 'Each API is probed directly, timing DNS, connect, TLS and first byte, and cross-checked against the provider\'s official status page. Outages open incidents automatically.',
  },
  {
    icon: 'git',
    title: 'Every SDK release, classified',
    text: 'Official SDK release feeds are read continuously. Major versions and explicit breaking-change notes are flagged, and an AI summary says what changed in one line.',
  },
  {
    icon: 'bell',
    title: 'Alerts where you work',
    text: 'Subscribe to an API and get email or a Slack, Discord or webhook message when it goes down, recovers, or ships a breaking change.',
  },
]

export default function HomePage() {
  const [stats, setStats] = useState(null)
  const [changes, setChanges] = useState(null)

  useEffect(() => {
    fetch('/api/stats').then((r) => r.json()).then(setStats).catch(() => setStats({ error: true }))
    fetch('/api/changelog?limit=6').then((r) => r.json()).then((d) => setChanges(d.entries || [])).catch(() => setChanges([]))
  }, [])

  const loading = !stats

  return (
    <>
      <section className={styles.hero}>
        <div className={`container ${styles.heroGrid}`}>
          <div className={styles.heroText}>
            <Link href="/observatory" className={styles.pill}>
              <StatusDot status={stats?.openIncidents ? 'degraded' : 'operational'} pulse />
              {loading ? 'Checking APIs…' : stats.error ? 'Live monitoring' : `${stats.operational} of ${stats.monitored} APIs operational right now`}
              <Icon name="arrow-right" size={14} />
            </Link>
            <h1 className={styles.title}>Know when the APIs you depend on change or break.</h1>
            <p className={styles.lede}>
              APIverse monitors {stats?.monitored || 'dozens of'} popular developer APIs around the clock, reads their official status pages,
              and tracks every SDK release, so outages and breaking changes reach you before they reach your users.
              {stats?.total > stats?.monitored ? ` Its catalog lists ${stats.total.toLocaleString()} APIs in all.` : ''}
            </p>
            <div className={styles.ctas}>
              <Link href="/discover" className="btn btn-primary btn-lg">Browse the catalog</Link>
              <Link href="/observatory" className="btn btn-secondary btn-lg">Live status</Link>
            </div>
          </div>

          <div className={`card ${styles.board}`}>
            <div className="card-header">
              <span className="card-title">Live status</span>
              <Link href="/observatory" className="small link">All APIs</Link>
            </div>
            <ul className={styles.boardList}>
              {loading
                ? Array.from({ length: 6 }, (_, i) => (
                  <li key={i} className={styles.boardRow}><Skeleton w={28} h={28} /><Skeleton w="40%" /><Skeleton w={60} /></li>
                ))
                : (stats.featured || []).map((a) => (
                  <li key={a.id}>
                    <Link href={`/discover/${a.id}`} className={styles.boardRow}>
                      <ApiLogo domain={a.domain} name={a.name} size={28} />
                      <div className={styles.boardName}>
                        <span>{a.name}</span>
                        <span className="tiny subtle">{a.categoryLabel}</span>
                      </div>
                      <div className={styles.boardMeta}>
                        <span className="tiny subtle tabular">{a.latency != null ? ms(a.latency) : ''}</span>
                        <span className={styles.boardStatus}><StatusDot status={a.status} />{STATUS_LABEL[a.status]}</span>
                      </div>
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        </div>
      </section>

      <section className={styles.numbers}>
        <div className={`container ${styles.numbersGrid}`}>
          {[
            ['APIs monitored', stats?.monitored],
            ['Checks in the last 24 h', stats?.checks24h?.toLocaleString()],
            ['Releases tracked this week', stats?.changes7d, stats?.breaking7d ? `${stats.breaking7d} breaking` : null],
            ['Average 30-day uptime', stats?.avgUptime != null ? pct(stats.avgUptime) : null],
          ].map(([label, value, hint]) => (
            <div key={label} className={styles.number}>
              <div className={`${styles.numberValue} tabular`}>{loading ? <Skeleton w={64} h={28} /> : value ?? '—'}</div>
              <div className={styles.numberLabel}>{label}{hint && <span className={styles.numberHint}> · {hint}</span>}</div>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <div className="container">
          <div className={styles.sectionHead}>
            <h2>What runs in the background</h2>
            <p>A separate monitor service does the work on a schedule, so the data on every page is measured, not typed in.</p>
          </div>
          <div className={styles.how}>
            {HOW.map((h) => (
              <div key={h.title} className={styles.howItem}>
                <div className={styles.howIcon}><Icon name={h.icon} size={18} /></div>
                <h3>{h.title}</h3>
                <p>{h.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className="container">
          <div className={styles.sectionHeadRow}>
            <div>
              <h2>Latest releases</h2>
              <p>Straight from official SDK release feeds.</p>
            </div>
            <Link href="/radar" className="btn btn-secondary btn-sm">Open Radar <Icon name="arrow-right" size={14} /></Link>
          </div>
          <div className={`card ${styles.changes}`}>
            {!changes
              ? Array.from({ length: 4 }, (_, i) => <div key={i} className={styles.change}><Skeleton w={28} h={28} /><Skeleton w="60%" /></div>)
              : changes.length === 0
                ? <div className="empty"><p>No releases recorded yet. The monitor fills this in on its first run.</p></div>
                : changes.map((c) => (
                  <a key={c.id} href={c.url || '/radar'} target={c.url ? '_blank' : undefined} rel="noreferrer" className={styles.change}>
                    <ApiLogo domain={c.domain} name={c.api} size={28} />
                    <div className={styles.changeBody}>
                      <div className={styles.changeTitle}>
                        <span>{c.api}</span>
                        <code className={styles.version}>{c.version}</code>
                        {c.type === 'breaking' && <span className="badge badge-bad">Breaking</span>}
                        {c.type === 'deprecation' && <span className="badge badge-warn">Deprecation</span>}
                      </div>
                      <p className={styles.changeSummary}>{c.summary}</p>
                    </div>
                    <span className="tiny subtle">{timeAgo(c.date)}</span>
                  </a>
                ))}
          </div>
        </div>
      </section>

      <section className={styles.section}>
        <div className={`container ${styles.tools}`}>
          <Link href="/compose" className={`card ${styles.tool}`}>
            <Icon name="layers" size={20} />
            <h3>Compose</h3>
            <p>Describe a workflow in plain English. Get the sequence of real API calls and a runnable Node.js script, and save it to your account.</p>
            <span className="small link">Open Compose</span>
          </Link>
          <Link href="/playground" className={`card ${styles.tool}`}>
            <Icon name="play" size={20} />
            <h3>Playground</h3>
            <p>Send a request to any public API from the browser, with headers, auth and body, and inspect the response and timing.</p>
            <span className="small link">Open Playground</span>
          </Link>
        </div>
      </section>
    </>
  )
}
