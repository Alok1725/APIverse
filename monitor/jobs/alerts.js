/**
 * Instant alerts (runs after every health check).
 *
 * Email is deliberately quiet; everything else goes into the morning summary
 * (morning.js):
 *  - only users who turned on "instant outage emails",
 *  - only for APIs they follow, only full outages (DOWN, not slow/degraded),
 *  - only once the outage is confirmed (still down after CONFIRM_MIN minutes),
 *  - at most one per API every COOLDOWN_H hours and USER_DAILY_MAX a day,
 *  - a recovery email only to people who got the outage email.
 *
 * Webhooks (Slack, Discord, any URL) cost nothing to send, so they get every
 * confirmed outage or slowdown, recoveries and breaking releases right away.
 */
import { db } from '../lib/util.js'
import { sendEmail, sendWebhook, emailHtml, appUrl } from '../lib/notify.js'
import { deliver, newToken, retryable, DELIVERED_OR_SENDING } from '../lib/deliver.js'

const WINDOW_MS = 24 * 3600 * 1000
const CONFIRM_MIN = Number(process.env.ALERT_CONFIRM_MINUTES || 10)
const COOLDOWN_H = 6
const USER_DAILY_MAX = 5

export async function unsubscribeUrlForUser(user) {
  let token = user.alertToken
  if (!token) {
    token = newToken()
    await db.user.update({ where: { id: user.id }, data: { alertToken: token } })
  }
  return appUrl(`/api/unsubscribe?t=${token}`)
}

/**
 * Active followers of the given APIs for one alert type, in one query, as
 * apiId → subscriptions. The monitor runs far from the database (GitHub's US
 * runners, Supabase in Mumbai), so one query per API would cost minutes.
 */
async function followersOf(apiIds, alertOn) {
  const map = new Map()
  if (!apiIds.length) return map
  const subs = await db.subscription.findMany({
    where: { apiId: { in: [...new Set(apiIds)] }, isActive: true, alertOn: { has: alertOn } },
    include: { user: { select: { id: true, email: true, instantOutages: true, alertToken: true } } },
  })
  for (const s of subs) map.set(s.apiId, [...(map.get(s.apiId) || []), s])
  return map
}

/** Has this person had an outage email about this API recently, or too many today? */
async function overLimit(email, apiId) {
  const since = new Date(Date.now() - COOLDOWN_H * 3600 * 1000)
  const recentIncidents = await db.incident.findMany({ where: { apiId, startedAt: { gte: new Date(Date.now() - WINDOW_MS - COOLDOWN_H * 3600 * 1000) } }, select: { id: true } })
  const [sameApi, today] = await Promise.all([
    // Only emails that went out (or are going out) count: a failed one never reached the person
    db.alertDelivery.count({ where: { channel: 'email', target: email, kind: 'incident_open', createdAt: { gte: since }, refId: { in: recentIncidents.map((i) => i.id) }, ...DELIVERED_OR_SENDING } }),
    db.alertDelivery.count({ where: { channel: 'email', target: email, kind: { in: ['incident_open', 'incident_resolved'] }, createdAt: { gte: new Date(Date.now() - WINDOW_MS) }, ...DELIVERED_OR_SENDING } }),
  ])
  return sameApi > 0 || today >= USER_DAILY_MAX
}

export async function alertsJob() {
  const now = Date.now()
  const since = new Date(now - WINDOW_MS)
  const confirmedBefore = new Date(now - CONFIRM_MIN * 60 * 1000)
  const stats = { sent: 0, failed: 0, events: 0, cooledDown: 0 }
  const api = { select: { id: true, slug: true, name: true } }

  // --- Confirmed incidents: started > CONFIRM_MIN ago and not resolved within it
  const incidents = await db.incident.findMany({
    where: { startedAt: { gte: since, lte: confirmedBefore } },
    include: { api },
  })
  const outageFollowers = await followersOf(incidents.map((i) => i.apiId), 'downtime')
  for (const inc of incidents) {
    const lasted = (inc.resolvedAt ?? new Date(now)) - inc.startedAt
    if (lasted < CONFIRM_MIN * 60 * 1000) continue // a blip that cleared on its own
    stats.events++
    const link = appUrl(`/discover/${inc.api.slug}`)
    const down = inc.status === 'DOWN'
    const msg = {
      title: `${inc.api.name} is ${down ? 'down' : 'degraded'}`,
      text: `${inc.title}. Detected ${inc.startedAt.toUTCString()}${inc.resolvedAt ? ', since resolved' : ', still ongoing'}.`,
      link,
    }

    for (const sub of outageFollowers.get(inc.apiId) || []) {
      if (sub.webhook) {
        await deliver(stats, { kind: 'incident_open', refId: inc.id, channel: 'webhook', target: sub.webhook, send: () => sendWebhook(sub.webhook, { ...msg, event: 'incident_open' }) })
      }
      const user = sub.user
      if (!down || !user?.email || !user.instantOutages || !sub.channels.includes('email') || inc.resolvedAt) continue
      const prior = await db.alertDelivery.findUnique({ where: { kind_refId_channel_target: { kind: 'incident_open', refId: inc.id, channel: 'email', target: user.email } } })
      if (prior && !retryable(prior)) continue // sent already (a failed send is retried for a while)
      if (await overLimit(user.email, inc.apiId)) { stats.cooledDown++; continue }
      const unsubscribeUrl = await unsubscribeUrlForUser(user)
      await deliver(stats, {
        kind: 'incident_open', refId: inc.id, channel: 'email', target: user.email, subject: msg.title, link,
        send: (trackId) => sendEmail({ to: user.email, subject: msg.title, text: `${msg.text}\n\n${link}`, html: emailHtml({ heading: msg.title, lines: [msg.text], link, trackId, unsubscribeUrl }), unsubscribeUrl }),
      })
    }
  }

  // --- Recoveries: only to whoever was told about the outage
  const resolved = await db.incident.findMany({ where: { resolvedAt: { gte: since } }, include: { api } })
  const toldRows = resolved.length
    ? await db.alertDelivery.findMany({ where: { kind: 'incident_open', refId: { in: resolved.map((i) => i.id) }, ok: true }, select: { refId: true, channel: true, target: true } })
    : []
  for (const inc of resolved) {
    const told = toldRows.filter((t) => t.refId === inc.id)
    if (!told.length) continue
    stats.events++
    const mins = Math.max(1, Math.round((inc.resolvedAt - inc.startedAt) / 60000))
    const link = appUrl(`/discover/${inc.api.slug}`)
    const msg = { title: `${inc.api.name} has recovered`, text: `Back to normal after ${mins} min: ${inc.title}.`, link }
    for (const t of told) {
      if (t.channel === 'webhook') {
        await deliver(stats, { kind: 'incident_resolved', refId: inc.id, channel: 'webhook', target: t.target, send: () => sendWebhook(t.target, { ...msg, event: 'incident_resolved' }) })
      } else {
        const user = await db.user.findUnique({ where: { email: t.target }, select: { id: true, alertToken: true } })
        const unsubscribeUrl = user ? await unsubscribeUrlForUser(user) : undefined
        await deliver(stats, {
          kind: 'incident_resolved', refId: inc.id, channel: 'email', target: t.target, subject: msg.title, link,
          send: (trackId) => sendEmail({ to: t.target, subject: msg.title, text: `${msg.text}\n\n${link}`, html: emailHtml({ heading: msg.title, lines: [msg.text], link, trackId, unsubscribeUrl }), unsubscribeUrl }),
        })
      }
    }
  }

  // --- Breaking releases: webhooks now; email subscribers get them in the morning summary
  const changes = await db.changelog.findMany({
    where: { detectedAt: { gte: since }, publishedAt: { gte: new Date(now - 3 * WINDOW_MS) }, OR: [{ isBreaking: true }, { severity: 'MAJOR' }] },
    include: { api: { select: { slug: true, name: true } } },
  })
  const changeFollowers = await followersOf(changes.map((c) => c.apiId), 'breaking_change')
  for (const c of changes) {
    const subs = (changeFollowers.get(c.apiId) || []).filter((s) => s.webhook)
    if (!subs.length) continue
    stats.events++
    const msg = { title: `${c.isBreaking ? 'Breaking change' : 'Deprecation'}: ${c.api.name} ${c.version || c.title}`, text: c.aiSummary || c.description, link: c.sourceUrl || appUrl('/radar') }
    for (const sub of subs) {
      await deliver(stats, { kind: 'changelog', refId: c.id, channel: 'webhook', target: sub.webhook, send: () => sendWebhook(sub.webhook, { ...msg, event: 'changelog' }) })
    }
  }

  return stats
}
