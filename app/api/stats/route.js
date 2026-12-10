import { db } from '@/lib/db'
import { toCard, CARD_SELECT } from '@/lib/catalog'

/** Platform-wide numbers for the home page: all measured, none hard-coded. */
export async function GET() {
  try {
    const since7 = new Date(Date.now() - 7 * 86400000)
    const [total, monitored, operational, openIncidents, changes7d, breaking7d, uptime, latency, featured, checks24h] = await Promise.all([
      db.api.count(),
      db.api.count({ where: { lastCheckedAt: { not: null } } }),
      db.api.count({ where: { currentStatus: 'OPERATIONAL' } }),
      db.incident.count({ where: { resolvedAt: null } }),
      db.changelog.count({ where: { publishedAt: { gte: since7 } } }),
      db.changelog.count({ where: { publishedAt: { gte: since7 }, isBreaking: true } }),
      db.api.aggregate({ _avg: { uptime30d: true }, where: { uptime30d: { not: null } } }),
      db.api.aggregate({ _avg: { avgLatency: true }, where: { avgLatency: { not: null } } }),
      db.api.findMany({ where: { isFeatured: true }, take: 6, orderBy: { name: 'asc' }, select: CARD_SELECT }),
      db.healthLog.count({ where: { checkedAt: { gte: new Date(Date.now() - 86400000) } } }),
    ])

    return Response.json({
      total,
      monitored,
      operational,
      openIncidents,
      changes7d,
      breaking7d,
      checks24h,
      avgUptime: uptime._avg.uptime30d != null ? Math.round(uptime._avg.uptime30d * 100) / 100 : null,
      avgLatency: latency._avg.avgLatency != null ? Math.round(latency._avg.avgLatency) : null,
      featured: featured.map(toCard),
    })
  } catch (err) {
    console.error('[/api/stats]', err)
    return Response.json({ error: 'Database unavailable' }, { status: 503 })
  }
}
