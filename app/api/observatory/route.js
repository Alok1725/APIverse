import { db } from '@/lib/db'
import { toCard, CARD_SELECT, dailyBuckets } from '@/lib/catalog'

export async function GET() {
  try {
    // Monitored APIs only: curated ones plus imported ones someone follows
    const apis = await db.api.findMany({
      where: { OR: [{ monitored: true }, { savedBy: { some: {} } }, { subscriptions: { some: { isActive: true } } }] },
      orderBy: [{ popularity: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }],
      select: { ...CARD_SELECT, id: true, p95Latency: true, statusPageUrl: true },
    })

    const [days, openIncidents, recentIncidents, lastRun] = await Promise.all([
      dailyBuckets(apis.map((a) => a.id), 30),
      db.incident.findMany({ where: { resolvedAt: null }, select: { apiId: true, title: true, status: true, startedAt: true } }),
      db.incident.findMany({
        orderBy: { startedAt: 'desc' },
        take: 12,
        include: { api: { select: { slug: true, name: true, websiteUrl: true, docsUrl: true, baseUrl: true } } },
      }),
      db.monitorRun.findFirst({ where: { job: 'health', ok: true }, orderBy: { startedAt: 'desc' }, select: { finishedAt: true, summary: true } }),
    ])

    const openBy = Object.fromEntries(openIncidents.map((i) => [i.apiId, i]))
    const rows = apis.map((a) => ({
      ...toCard(a),
      p95: a.p95Latency,
      hasStatusPage: !!a.statusPageUrl,
      days: days[a.id].map((d) => ({ day: d.day, status: d.status, uptime: d.uptime })),
      incident: openBy[a.id] ? { title: openBy[a.id].title, since: openBy[a.id].startedAt } : null,
    }))

    const count = (s) => rows.filter((r) => r.status === s).length
    const latencies = rows.map((r) => r.latency).filter((x) => x != null)

    return Response.json({
      apis: rows,
      summary: {
        total: rows.length,
        operational: count('operational'),
        degraded: count('degraded'),
        down: count('down'),
        maintenance: count('maintenance'),
        unknown: count('unknown'),
        medianLatency: latencies.length ? latencies.sort((a, b) => a - b)[Math.floor(latencies.length / 2)] : null,
        openIncidents: openIncidents.length,
      },
      incidents: recentIncidents.map((i) => ({
        id: i.id, title: i.title, status: i.status.toLowerCase(), startedAt: i.startedAt, resolvedAt: i.resolvedAt,
        api: { id: i.api.slug, name: i.api.name },
      })),
      lastCheckedAt: lastRun?.finishedAt ?? null,
    })
  } catch (err) {
    console.error('[/api/observatory]', err)
    return Response.json({ apis: [], summary: null, incidents: [], error: 'Database unavailable' }, { status: 503 })
  }
}
