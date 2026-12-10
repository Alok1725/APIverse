/**
 * Housekeeping jobs: sync monitoring sources, weekly digest, data retention.
 */
import { SOURCES, feedsFor } from '../sources.js'
import { db } from '../lib/util.js'
import { embeddingsJob } from './embeddings.js'
import { sendEmail, emailEnabled, emailHtml, appUrl } from '../lib/notify.js'
import { deliver, newToken } from '../lib/deliver.js'

/** Write status pages, probe overrides and feeds from sources.js into the Api table. */
export async function syncJob() {
  const apis = await db.api.findMany({ where: { source: 'curated' }, select: { id: true, slug: true } })
  let updated = 0
  for (const api of apis) {
    const s = SOURCES[api.slug]
    if (!s) continue
    await db.api.update({
      where: { id: api.id },
      data: {
        statusPageUrl: s.status || null,
        healthCheckUrl: s.probe || null,
        changelogFeeds: feedsFor(api.slug),
      },
    })
    updated++
  }
  // New catalog entries also need a search vector (no-op when all are embedded)
  const embeddings = await embeddingsJob({ force: false }).catch((err) => ({ error: err.message.slice(0, 200) }))
  return { apis: apis.length, updated, unknown: apis.filter((a) => !SOURCES[a.slug]).map((a) => a.slug), embeddings }
}

/** Delete old raw data so the free database tier never fills up. */
export async function cleanupJob() {
  const days = (n) => new Date(Date.now() - n * 24 * 3600 * 1000)
  const [logs, daily, runs, deliveries, incidents] = await Promise.all([
    // Raw checks for a week (latency detail); daily rollups keep the long history
    db.healthLog.deleteMany({ where: { checkedAt: { lt: days(Number(process.env.HEALTHLOG_RETENTION_DAYS || 7)) } } }),
    db.healthDaily.deleteMany({ where: { day: { lt: days(400).toISOString().slice(0, 10) } } }),
    db.monitorRun.deleteMany({ where: { startedAt: { lt: days(30) } } }),
    db.alertDelivery.deleteMany({ where: { createdAt: { lt: days(90) } } }),
    db.incident.deleteMany({ where: { resolvedAt: { lt: days(180) } } }),
  ])
  return { healthLogs: logs.count, healthDaily: daily.count, monitorRuns: runs.count, alertDeliveries: deliveries.count, incidents: incidents.count }
}

/** Weekly digest for Radar subscribers with alertType 'all'. */
export async function digestJob() {
  if (!emailEnabled()) return { skipped: 'email not configured' }
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000)
  const week = (() => {
    const d = new Date()
    const onejan = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
    return `${d.getUTCFullYear()}-W${Math.ceil(((d - onejan) / 86400000 + onejan.getUTCDay() + 1) / 7)}`
  })()

  const [changes, incidents, recipients] = await Promise.all([
    db.changelog.findMany({
      where: { publishedAt: { gte: since } },
      orderBy: [{ isBreaking: 'desc' }, { publishedAt: 'desc' }],
      take: 15,
      include: { api: { select: { name: true } } },
    }),
    db.incident.findMany({ where: { startedAt: { gte: since } }, include: { api: { select: { name: true } } }, take: 10 }),
    db.alertSubscription.findMany({ where: { alertType: 'all', confirmedAt: { not: null } } }),
  ])
  if (!changes.length && !incidents.length) return { skipped: 'nothing happened this week' }

  const lines = [
    `${changes.length} releases and ${incidents.length} incidents across monitored APIs this week.`,
    ...changes.map((c) => `${c.isBreaking ? '[Breaking] ' : ''}${c.api.name} ${c.version}: ${c.aiSummary || c.description}`.slice(0, 220)),
    ...incidents.map((i) => `[Incident] ${i.title}${i.resolvedAt ? ' (resolved)' : ' (ongoing)'}`),
  ]

  const subject = `APIverse weekly: ${changes.length} releases, ${incidents.length} incidents`
  const link = appUrl('/radar')
  const stats = { sent: 0, failed: 0 }
  for (const r of recipients) {
    let token = r.token
    if (!token) {
      token = newToken()
      await db.alertSubscription.update({ where: { id: r.id }, data: { token } })
    }
    const unsubscribeUrl = appUrl(`/api/unsubscribe?t=${token}`)
    await deliver(stats, {
      kind: 'digest', refId: week, channel: 'email', target: r.email, subject, link,
      send: (trackId) => sendEmail({ to: r.email, subject, text: lines.join('\n'), unsubscribeUrl, html: emailHtml({ heading: 'Your weekly API digest', lines, link, linkLabel: 'Open Radar', trackId, unsubscribeUrl }) }),
    })
  }
  const { sent, failed } = stats
  return { week, recipients: recipients.length, sent, failed }
}
