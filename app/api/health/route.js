import { db } from '@/lib/db'
import { findApi, dailyBuckets } from '@/lib/catalog'

/** Real health history for one API, from the monitor's HealthLog rows. */
export async function GET(request) {
  const apiId = new URL(request.url).searchParams.get('apiId')
  if (!apiId) return Response.json({ error: 'apiId required' }, { status: 400 })

  try {
    const api = await findApi(apiId)
    if (!api) return Response.json({ error: 'API not found' }, { status: 404 })

    const [days, recent, incidents, latest] = await Promise.all([
      dailyBuckets([api.id], 30),
      db.healthLog.findMany({
        where: { apiId: api.id },
        orderBy: { checkedAt: 'desc' },
        take: 48,
        select: { status: true, latency: true, statusCode: true, errorMsg: true, source: true, dnsMs: true, connectMs: true, tlsMs: true, ttfbMs: true, checkedAt: true },
      }),
      db.incident.findMany({ where: { apiId: api.id }, orderBy: { startedAt: 'desc' }, take: 10 }),
      db.healthLog.findFirst({ where: { apiId: api.id, providerStatus: { not: null } }, orderBy: { checkedAt: 'desc' }, select: { providerStatus: true } }),
    ])

    return Response.json({
      status: api.currentStatus.toLowerCase(),
      lastCheckedAt: api.lastCheckedAt,
      lastStatusChangeAt: api.lastStatusChangeAt,
      uptime30d: api.uptime30d,
      uptime90d: api.uptime90d,
      avgLatency: api.avgLatency,
      p95Latency: api.p95Latency,
      ssl: api.sslExpiresAt ? { expiresAt: api.sslExpiresAt, issuer: api.sslIssuer } : null,
      sources: {
        statusPage: api.statusPageUrl,
        probe: api.healthCheckUrl || (api.baseUrl && !/YOUR_|</.test(api.baseUrl) ? api.baseUrl : null),
      },
      providerStatus: latest?.providerStatus ?? null,
      days: days[api.id],
      recent,
      incidents,
    })
  } catch (err) {
    console.error('[/api/health]', err)
    return Response.json({ error: 'Database unavailable' }, { status: 503 })
  }
}
