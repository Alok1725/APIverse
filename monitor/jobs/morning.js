/**
 * Morning summary: one email per person at 09:00 in their own timezone,
 * covering the last 24 hours, sent only when there is something to report.
 *
 *  - Signed-in users (dailySummary on): a table of the APIs they follow
 *    (status now, 24 h uptime, incidents, releases), what happened to them,
 *    and the biggest outages among popular APIs.
 *  - Email-only Radar subscribers: breaking changes / deprecations.
 *
 * Runs every 15 minutes with the health check; each person is due once their
 * local time is between 09:00 and 12:00 and they have not had today's email
 * (AlertDelivery key 'morning' + their local date), so a missed run catches up.
 */
import { db, log } from '../lib/util.js'
import { sendEmail, summaryHtml, appUrl } from '../lib/notify.js'
import { deliver, newToken } from '../lib/deliver.js'
import { unsubscribeUrlForUser } from './alerts.js'

const SEND_HOUR = 9
const LAST_HOUR = 12
const DAY_MS = 24 * 3600 * 1000
const BIG_OUTAGE_MIN = 30
const POPULAR = 150

function localDate(tz) {
  const fmt = (zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())
  let parts
  try { parts = fmt(tz || process.env.DEFAULT_TIMEZONE || 'UTC') } catch { parts = fmt('UTC') }
  const get = (t) => parts.find((p) => p.type === t).value
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
}

const minutes = (ms) => {
  const m = Math.max(1, Math.round(ms / 60000))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export async function morningJob({ force = process.argv.includes('--force'), dryRun = process.argv.includes('--dry-run') } = {}) {
  const now = Date.now()
  const since = new Date(now - DAY_MS)
  const stats = { sent: 0, failed: 0, due: 0, quiet: 0 }
  // --dry-run: report what would be sent, send nothing
  const send = dryRun
    ? async (_stats, d) => { (stats.preview ??= []).push({ to: d.target.replace(/(.).*@/, '$1***@'), subject: d.subject }) }
    : deliver
  const isDue = (tz) => {
    const l = localDate(tz)
    return force || (l.hour >= SEND_HOUR && l.hour < LAST_HOUR) ? l.date : null
  }

  // Biggest outages among popular APIs (shared by every summary)
  const outages = await db.incident.findMany({
    where: { status: 'DOWN', api: { popularity: { lte: POPULAR } }, OR: [{ startedAt: { gte: since } }, { resolvedAt: null }, { resolvedAt: { gte: since } }] },
    include: { api: { select: { name: true } } },
  })
  const big = outages
    .map((i) => ({ i, ms: (i.resolvedAt ?? new Date(now)) - i.startedAt }))
    .filter((x) => x.ms >= BIG_OUTAGE_MIN * 60000)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 3)
    .map(({ i, ms }) => `${i.api.name}: down for ${minutes(ms)}${i.resolvedAt ? '' : ', still ongoing'}. ${i.title}`)

  // Breaking changes / deprecations across the catalog (for Radar subscribers)
  const catalogChanges = await db.changelog.findMany({
    where: { publishedAt: { gte: since }, OR: [{ isBreaking: true }, { severity: 'MAJOR' }] },
    include: { api: { select: { name: true } } },
    orderBy: { publishedAt: 'desc' },
  })
  const changeLine = (c) => `${c.isBreaking ? 'Breaking' : 'Deprecation'} · ${c.api.name} ${c.version || ''}: ${(c.aiSummary || c.description).slice(0, 200)}`
  const radar = new Map() // email → { types, tz, rows }
  for (const r of await db.alertSubscription.findMany({ where: { confirmedAt: { not: null } } })) { // double opt-in
    const e = radar.get(r.email) ?? { types: new Set(), tz: r.timezone, rows: [] }
    e.types.add(r.alertType)
    e.rows.push(r)
    radar.set(r.email, e)
  }
  const radarLines = (types) => catalogChanges
    .filter((c) => types.has('all') || (c.isBreaking ? types.has('breaking') : types.has('deprecation')))
    .slice(0, 8)
    .map(changeLine)

  // --- Signed-in users following APIs
  const users = await db.user.findMany({
    where: { dailySummary: true, subscriptions: { some: { isActive: true, channels: { has: 'email' } } } },
    select: {
      id: true, email: true, timezone: true, alertToken: true,
      subscriptions: { where: { isActive: true }, select: { alertOn: true, api: { select: { id: true, slug: true, name: true, currentStatus: true, popularity: true } } } },
    },
  })
  const dueUsers = users.map((u) => ({ u, date: isDue(u.timezone) })).filter((x) => x.date)
  const apiIds = [...new Set(dueUsers.flatMap(({ u }) => u.subscriptions.map((s) => s.api.id)))]

  const [checks, incidents, releases] = apiIds.length ? await Promise.all([
    db.$queryRaw`SELECT "apiId", count(*)::int AS checks, sum(CASE WHEN status = 'DOWN' THEN 1 ELSE 0 END)::int AS down
                 FROM "HealthLog" WHERE "checkedAt" >= ${since} AND status <> 'UNKNOWN' AND "apiId" = ANY(${apiIds}) GROUP BY 1`,
    db.incident.findMany({ where: { apiId: { in: apiIds }, OR: [{ startedAt: { gte: since } }, { resolvedAt: null }, { resolvedAt: { gte: since } }] }, orderBy: { startedAt: 'asc' } }),
    db.changelog.findMany({ where: { apiId: { in: apiIds }, publishedAt: { gte: since } }, orderBy: { publishedAt: 'desc' } }),
  ]) : [[], [], []]
  const uptimeOf = Object.fromEntries(checks.map((c) => [c.apiId, Math.round(((c.checks - c.down) / c.checks) * 10000) / 100]))

  for (const { u, date } of dueUsers) {
    stats.due++
    const subs = u.subscriptions.sort((a, b) => (a.api.popularity ?? 1e9) - (b.api.popularity ?? 1e9))
    const lines = []
    const rows = []
    let incidentCount = 0
    let breakingCount = 0
    for (const s of subs) {
      const a = s.api
      const inc = incidents.filter((i) => i.apiId === a.id)
      const rel = releases.filter((r) => r.apiId === a.id)
      const important = rel.filter((r) => r.isBreaking || r.severity === 'MAJOR')
      if (s.alertOn.includes('downtime')) {
        for (const i of inc) {
          const ms = (i.resolvedAt ?? new Date(now)) - i.startedAt
          if (ms < 10 * 60000 && i.resolvedAt) continue // short blips stay in the numbers, not the text
          incidentCount++
          lines.push(`${a.name} was ${i.status === 'DOWN' ? 'down' : 'degraded'} for ${minutes(ms)}${i.resolvedAt ? '' : ' and still is'}: ${i.title}`)
        }
      }
      if (s.alertOn.includes('breaking_change')) {
        for (const r of important) { breakingCount++; lines.push(changeLine({ ...r, api: a })) }
      }
      rows.push([
        a.name,
        { status: a.currentStatus },
        uptimeOf[a.id] != null ? `${uptimeOf[a.id]}%` : '—',
        inc.length ? String(inc.length) : '0',
        rel.length ? `${rel.length}${important.length ? ` (${important.length} major)` : ''}` : '0',
      ])
    }
    const mine = radar.get(u.email)
    const radarExtra = mine ? radarLines(mine.types).filter((l) => !lines.includes(l)) : []
    if (mine) radar.delete(u.email) // one email per person

    if (!lines.length && !big.length && !radarExtra.length) { stats.quiet++; continue }

    const subject = lines.length
      ? `Your APIs: ${[incidentCount && plural(incidentCount, 'incident'), breakingCount && plural(breakingCount, 'breaking change')].filter(Boolean).join(', ') || 'updates'} in the last 24 h`
      : 'Morning summary: your APIs were quiet; notable outages elsewhere'
    const sections = [
      ...(lines.length ? [{ title: 'What happened to your APIs', lines }] : []),
      { title: 'APIs you follow', columns: ['API', 'Now', 'Uptime 24 h', 'Incidents', 'Releases'], rows: rows.slice(0, 25) },
      ...(big.length ? [{ title: 'Major outages among popular APIs', lines: big }] : []),
      ...(radarExtra.length ? [{ title: 'Breaking changes across the catalog', lines: radarExtra }] : []),
    ]
    const unsubscribeUrl = await unsubscribeUrlForUser(u)
    const link = appUrl('/dashboard')
    const text = [subject, '', ...sections.flatMap((s) => [s.title, ...(s.lines || s.rows.map((r) => r.map((c) => c?.status || c).join(' | '))), ''])].join('\n')
    await send(stats, {
      kind: 'morning', refId: date, channel: 'email', target: u.email, subject, link,
      send: (trackId) => sendEmail({
        to: u.email, subject, text: `${text}\n${link}`, unsubscribeUrl,
        html: summaryHtml({ heading: subject, intro: `Here is the last 24 hours for the ${plural(subs.length, 'API')} you follow.`, sections, link, trackId, unsubscribeUrl }),
      }),
    })
  }

  // --- Email-only Radar subscribers
  for (const [email, e] of radar) {
    const date = isDue(e.tz)
    if (!date) continue
    stats.due++
    const lines = radarLines(e.types)
    if (!lines.length) { stats.quiet++; continue }
    let token = e.rows.find((r) => r.token)?.token
    if (!token) {
      token = newToken()
      await db.alertSubscription.update({ where: { id: e.rows[0].id }, data: { token } })
    }
    const unsubscribeUrl = appUrl(`/api/unsubscribe?t=${token}`)
    const subject = `${plural(lines.length, 'breaking change')} or deprecations in the last 24 h`
    const link = appUrl('/radar')
    await send(stats, {
      kind: 'morning', refId: date, channel: 'email', target: email, subject, link,
      send: (trackId) => sendEmail({
        to: email, subject, text: `${lines.join('\n')}\n\n${link}`, unsubscribeUrl,
        html: summaryHtml({ heading: subject, intro: 'Releases flagged on Radar since yesterday morning.', sections: [{ title: 'Changes', lines }], link, linkLabel: 'Open Radar', trackId, unsubscribeUrl }),
      }),
    })
  }

  if (stats.skippedBudget) log('morning', `daily email budget reached; ${stats.skippedBudget} summaries wait for the next run`)
  return stats
}
