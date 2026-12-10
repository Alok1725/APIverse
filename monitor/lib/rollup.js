/**
 * Daily health rollups. Raw HealthLog rows (~500 bytes each, one per check)
 * are kept for a week; HealthDaily keeps one small row per API per day, which
 * is all the 30/90-day uptime bars and percentages need. This is what keeps
 * hundreds of monitored APIs inside the free 500 MB database.
 */
import { db } from './util.js'

const dayStart = (daysAgo) => {
  const d = new Date()
  d.setUTCHours(0, 0, 0, 0)
  d.setUTCDate(d.getUTCDate() - daysAgo)
  return d
}

/** Recompute HealthDaily rows for every day from `since` (default: yesterday) up to now. */
export async function rollupDays(since = dayStart(1)) {
  return db.$executeRaw`
    INSERT INTO "HealthDaily" (id, "apiId", day, checks, down, degraded, latency, "updatedAt")
    SELECT md5(l."apiId" || to_char(date_trunc('day', l."checkedAt"), 'YYYY-MM-DD')),
           l."apiId",
           to_char(date_trunc('day', l."checkedAt"), 'YYYY-MM-DD'),
           count(*)::int,
           sum(CASE WHEN l.status = 'DOWN' THEN 1 ELSE 0 END)::int,
           sum(CASE WHEN l.status = 'DEGRADED' THEN 1 ELSE 0 END)::int,
           round(avg(l.latency))::int,
           now()
    FROM "HealthLog" l
    WHERE l."checkedAt" >= ${since} AND l.status <> 'UNKNOWN'
    GROUP BY l."apiId", 3
    ON CONFLICT ("apiId", day) DO UPDATE
      SET checks = EXCLUDED.checks, down = EXCLUDED.down, degraded = EXCLUDED.degraded,
          latency = EXCLUDED.latency, "updatedAt" = now()`
}

/** Uptime 30d/90d from rollups; average and p95 latency from the last 24 h of raw checks. */
export async function recomputeStats() {
  const d30 = dayStart(29).toISOString().slice(0, 10)
  const d90 = dayStart(89).toISOString().slice(0, 10)
  const since24h = new Date(Date.now() - 24 * 3600 * 1000)

  const uptime = await db.$executeRaw`
    UPDATE "Api" a SET "uptime30d" = s.u30, "uptime90d" = s.u90
    FROM (
      SELECT "apiId",
             round((100.0 * (sum(checks) FILTER (WHERE day >= ${d30}) - sum(down) FILTER (WHERE day >= ${d30}))
                   / nullif(sum(checks) FILTER (WHERE day >= ${d30}), 0))::numeric, 2)::float8 AS u30,
             round((100.0 * (sum(checks) - sum(down)) / nullif(sum(checks), 0))::numeric, 2)::float8 AS u90
      FROM "HealthDaily" WHERE day >= ${d90} GROUP BY "apiId"
    ) s
    WHERE a.id = s."apiId"`

  await db.$executeRaw`
    UPDATE "Api" a SET "avgLatency" = s.avg, "p95Latency" = s.p95
    FROM (
      SELECT "apiId", round(avg(latency))::int AS avg,
             round(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency))::int AS p95
      FROM "HealthLog" WHERE "checkedAt" >= ${since24h} AND latency IS NOT NULL GROUP BY "apiId"
    ) s
    WHERE a.id = s."apiId"`

  return uptime
}
