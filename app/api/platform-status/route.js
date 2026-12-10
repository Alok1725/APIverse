import { db } from '@/lib/db'
import { redis } from '@/lib/redis'

/**
 * Real status of APIverse's own services. Each component is checked live, and
 * the monitor's freshness comes from its recorded runs (MonitorRun).
 */
const HEALTH_EVERY_MIN = Number(process.env.MONITOR_HEALTH_EVERY_MIN || 15)

async function timed(fn) {
  const t0 = Date.now()
  try {
    await fn()
    return { ok: true, ms: Date.now() - t0 }
  } catch (err) {
    // The page is public: log the detail, show a generic reason (no hostnames or credentials)
    console.error('[platform-status]', err.message)
    return { ok: false, ms: Date.now() - t0, error: /timeout|timed out/i.test(err.message) ? 'Timed out' : 'Not reachable' }
  }
}

export const dynamic = 'force-dynamic'

export async function GET() {
  const dbCheck = await timed(() => db.$queryRaw`SELECT 1`)

  const components = [
    { id: 'web', name: 'Web app', status: 'operational', detail: 'Serving this page' },
    { id: 'database', name: 'Database', status: dbCheck.ok ? 'operational' : 'down', detail: dbCheck.ok ? `Query in ${dbCheck.ms} ms` : 'Unreachable' },
  ]

  const cache = await timed(() => redis.ping())
  components.push({
    id: 'cache', name: 'Cache & rate limiting',
    status: cache.ok ? 'operational' : 'degraded',
    detail: redis.isMemory ? 'In-memory (no Redis configured)' : cache.ok ? `Redis ping ${cache.ms} ms` : 'Redis unreachable',
  })

  let days = []
  if (dbCheck.ok) {
    const [lastHealth, lastChangelog, lastAlerts, runs] = await Promise.all([
      db.monitorRun.findFirst({ where: { job: 'health' }, orderBy: { startedAt: 'desc' } }),
      db.monitorRun.findFirst({ where: { job: 'changelog' }, orderBy: { startedAt: 'desc' } }),
      db.monitorRun.findFirst({ where: { job: 'alerts' }, orderBy: { startedAt: 'desc' } }),
      db.monitorRun.findMany({
        where: { job: 'health', startedAt: { gte: new Date(Date.now() - 30 * 86400000) } },
        select: { startedAt: true, ok: true },
      }),
    ])

    const ageMin = (r) => (r ? (Date.now() - new Date(r.finishedAt || r.startedAt)) / 60000 : Infinity)
    const freshness = (r, every) => {
      if (!r) return { status: 'unknown', detail: 'Has not run yet' }
      if (!r.ok && r.finishedAt) return { status: 'degraded', detail: `Last run failed ${Math.round(ageMin(r))} min ago` }
      if (ageMin(r) > every * 3) return { status: 'degraded', detail: `Last run ${Math.round(ageMin(r))} min ago (expected every ${every} min)` }
      return { status: 'operational', detail: `Last run ${Math.max(0, Math.round(ageMin(r)))} min ago` }
    }
    components.push(
      { id: 'monitor-health', name: 'Health monitoring', ...freshness(lastHealth, HEALTH_EVERY_MIN) },
      { id: 'monitor-changelog', name: 'Change detection', ...freshness(lastChangelog, 6 * 60) },
      {
        id: 'alerts', name: 'Alert delivery',
        ...((process.env.GMAIL_APP_PASSWORD || process.env.RESEND_API_KEY) ? freshness(lastAlerts, HEALTH_EVERY_MIN) : { status: 'degraded', detail: 'Email not configured: webhooks only' }),
      },
    )

    // 30-day bars from real monitor runs: share of successful health runs per day
    const byDay = {}
    for (const r of runs) {
      const d = r.startedAt.toISOString().slice(0, 10)
      byDay[d] ??= { total: 0, ok: 0 }
      byDay[d].total++
      if (r.ok) byDay[d].ok++
    }
    days = Array.from({ length: 30 }, (_, i) => {
      const day = new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10)
      const b = byDay[day]
      if (!b) return { day, status: 'nodata', uptime: null }
      const uptime = Math.round((b.ok / b.total) * 1000) / 10
      return { day, status: uptime >= 99 ? 'operational' : uptime >= 90 ? 'degraded' : 'down', uptime }
    })
  }

  const ai = ['GEMINI_API_KEY', 'GROQ_API_KEY'].filter((k) => process.env[k])
  components.push({
    id: 'ai', name: 'AI features',
    status: ai.length ? 'operational' : 'degraded',
    detail: ai.length ? `${ai.length === 2 ? 'Gemini + Groq' : ai[0].startsWith('GEMINI') ? 'Gemini' : 'Groq'} configured` : 'No AI provider key configured',
  })

  const rank = { operational: 0, unknown: 1, degraded: 2, down: 3 }
  const overall = components.reduce((w, c) => (rank[c.status] > rank[w] ? c.status : w), 'operational')

  return Response.json({ overall, components, days, checkedAt: new Date().toISOString() })
}
