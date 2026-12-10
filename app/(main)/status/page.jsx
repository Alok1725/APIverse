'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Icon, Skeleton, StatusBadge, StatusDot, UptimeBars } from '@/components/ui'
import { timeAgo } from '@/lib/format'
import styles from './status.module.css'

const HEADLINE = {
  operational: 'All systems operational',
  degraded: 'Some features are limited',
  down: 'Service disruption',
  unknown: 'Status unknown',
}

export default function StatusPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)

  const fetchStatus = useCallback(() => {
    return fetch('/api/platform-status', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => { setData(d); setError(false) })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    fetchStatus()
    const t = setInterval(fetchStatus, 60000)
    return () => clearInterval(t)
  }, [fetchStatus])

  function load() {
    setLoading(true)
    fetchStatus()
  }

  const measured = data?.days?.filter((d) => d.uptime != null) || []
  const uptime = measured.length ? measured.reduce((s, d) => s + d.uptime, 0) / measured.length : null

  return (
    <div className="page container-narrow">
      <header className="page-header">
        <div>
          <h1>APIverse status</h1>
          <p>Live checks of this site’s own services. For the APIs in the catalog, see the <Link href="/observatory" className="link">Observatory</Link>.</p>
        </div>
      </header>

      {error && !data && <div className="notice notice-bad">Could not load status. The web app itself may be having trouble.</div>}

      {!data && !error && <Skeleton h={72} style={{ borderRadius: 12 }} />}

      {data && (
        <>
          <div className={styles.banner} data-status={data.overall}>
            <StatusDot status={data.overall} pulse />
            <div className={styles.bannerText}>
              <strong>{HEADLINE[data.overall] || HEADLINE.unknown}</strong>
              <span className="small">Checked {timeAgo(data.checkedAt)} · refreshes every minute</span>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
              <Icon name="refresh" size={14} /> {loading ? 'Checking…' : 'Recheck'}
            </button>
          </div>

          <section className="card">
            {data.components.map((c) => (
              <div key={c.id} className={styles.component}>
                <div className={styles.compText}>
                  <span className={styles.compName}>{c.name}</span>
                  <span className="small">{c.detail}</span>
                </div>
                <StatusBadge status={c.status} />
              </div>
            ))}
          </section>

          {data.days?.length > 0 && (
            <section className={`card card-pad ${styles.history}`}>
              <div className={styles.historyHead}>
                <span className="card-title">Monitor runs, last 30 days</span>
                <span className="small tabular">{uptime == null ? 'No runs recorded yet' : `${uptime.toFixed(1)}% successful`}</span>
              </div>
              <UptimeBars days={data.days} height={32} />
              <div className={styles.axis}><span>30 days ago</span><span>Today</span></div>
              <p className="small" style={{ marginTop: 12 }}>
                Each bar is the share of scheduled health checks that completed that day. Grey means no runs were recorded.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  )
}
