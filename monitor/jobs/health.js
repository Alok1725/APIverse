/**
 * Health job: checks every API, writes one HealthLog per API, opens/resolves
 * incidents on status transitions, then recomputes uptime and latency stats.
 *
 * Status of an API = the worse of:
 *   - its official status page (when it has one), and
 *   - a direct HTTP probe of its API host (when it has a public one).
 * Any HTTP answer below 500 counts as "up": an unauthenticated request to an
 * API normally gets 401/404, which still proves the service is answering.
 */
import { probeWithRetry } from '../lib/probe.js'
import { readStatusPage } from '../lib/statuspage.js'
import { probeUrlFor, SOURCES } from '../sources.js'
import { db, mapLimit, worst, log } from '../lib/util.js'
import { rollupDays, recomputeStats } from '../lib/rollup.js'

const SLOW_MS = Number(process.env.MONITOR_SLOW_MS || 3000)
const CONCURRENCY = Number(process.env.MONITOR_CONCURRENCY || 16)

function probeStatus(p) {
  if (!p) return null
  if (p.ok) return p.totalMs > SLOW_MS ? 'DEGRADED' : 'OPERATIONAL'
  if (p.statusCode && ![502, 503, 504].includes(p.statusCode)) return 'DEGRADED'
  return 'DOWN'
}

function incidentTitle(api, final, p, page) {
  if (page?.incidents?.length) return page.incidents[0].name
  if (page && page.status === final && page.status !== 'OPERATIONAL') return `${api.name}: ${page.description}`
  if (p && !p.ok) {
    return p.statusCode ? `${api.name} returning HTTP ${p.statusCode}` : `${api.name} unreachable (${p.error})`
  }
  if (p && p.totalMs > SLOW_MS) return `${api.name} responding slowly (${p.totalMs} ms)`
  return `${api.name} ${final.toLowerCase()}`
}

const GENERIC = new Set(['api', 'apis', 'the', 'and', 'for', 'service', 'services', 'rest', 'web', 'cloud', 'platform', 'public', 'data', 'amazon', 'aws', 'google', 'microsoft', 'azure'])

/**
 * Imported sub-services share their provider's status page: "Twilio - Fax"
 * should follow the page's Fax component, not every SMS region. Returns a
 * RegExp of the words that name the product, or null for the provider itself.
 */
function subjectFor(api) {
  if (api.source === 'curated' || !api.statusPageUrl) return null
  let brand = ''
  try { brand = new URL(api.statusPageUrl).hostname.split('.').slice(-2, -1)[0] } catch { /* keep empty */ }
  const words = api.name.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && w !== brand && !GENERIC.has(w) && !/^v\d+$/.test(w))
  if (!words.length) return null
  return new RegExp(`\\b(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'i')
}

async function checkOne(api) {
  const url = probeUrlFor(api)
  if (!url && !api.statusPageUrl) return { slug: api.slug, skipped: true }

  const [pr, sr] = await Promise.allSettled([
    url ? probeWithRetry(url) : Promise.resolve(null),
    api.statusPageUrl
      ? readStatusPage(api.statusPageUrl, {
          components: SOURCES[api.slug]?.components ? new RegExp(SOURCES[api.slug].components) : null,
          subject: subjectFor(api),
        })
      : Promise.resolve(null),
  ])
  const p = pr.status === 'fulfilled' ? pr.value : null
  const page = sr.status === 'fulfilled' ? sr.value : null

  const final = worst(probeStatus(p), page?.status) || 'UNKNOWN'
  const now = new Date()

  const providerStatus = page
    ? [page.description, ...page.degradedComponents].join(' · ').slice(0, 500)
    : sr.status === 'rejected' ? `status page unavailable: ${sr.reason?.message}`.slice(0, 200) : null

  await db.healthLog.create({
    data: {
      apiId: api.id,
      status: final,
      latency: p?.ok ? p.totalMs : null,
      statusCode: p?.statusCode ?? null,
      errorMsg: p && !p.ok ? (p.error || `HTTP ${p.statusCode}`) : null,
      source: p && page ? 'combined' : p ? 'probe' : 'statuspage',
      dnsMs: p?.dnsMs ?? null,
      connectMs: p?.connectMs ?? null,
      tlsMs: p?.tlsMs ?? null,
      ttfbMs: p?.ttfbMs ?? null,
      providerStatus,
      checkedAt: now,
    },
  })

  const changed = final !== api.currentStatus
  await db.api.update({
    where: { id: api.id },
    data: {
      currentStatus: final,
      lastCheckedAt: now,
      ...(changed ? { lastStatusChangeAt: now } : {}),
      ...(p?.cert ? { sslExpiresAt: p.cert.validTo, sslIssuer: p.cert.issuer } : {}),
    },
  })

  // Incidents: open on entering DEGRADED/DOWN, resolve on returning to OPERATIONAL
  const open = await db.incident.findFirst({ where: { apiId: api.id, resolvedAt: null }, orderBy: { startedAt: 'desc' } })
  let incident = null
  if (final === 'DEGRADED' || final === 'DOWN') {
    if (!open) {
      incident = await db.incident.create({
        data: {
          apiId: api.id,
          status: final,
          title: incidentTitle(api, final, p, page).slice(0, 300),
          detail: providerStatus,
          source: page && page.status === final ? 'statuspage' : 'probe',
          startedAt: now,
        },
      })
    } else if (worst(open.status, final) !== open.status) {
      await db.incident.update({ where: { id: open.id }, data: { status: final } })
    }
  } else if (final === 'OPERATIONAL' && open) {
    await db.incident.update({ where: { id: open.id }, data: { resolvedAt: now } })
  }

  return { slug: api.slug, status: final, latency: p?.totalMs ?? null, opened: !!incident, resolved: final === 'OPERATIONAL' && !!open }
}

export async function healthJob() {
  // Monitored APIs (plus imported ones someone saved or follows) that are due:
  // top tier every 15 min, second tier hourly (Api.checkEvery)
  const due = await db.$queryRaw`
    SELECT a.id FROM "Api" a
    WHERE (a.monitored
           OR EXISTS (SELECT 1 FROM "SavedApi" s WHERE s."apiId" = a.id)
           OR EXISTS (SELECT 1 FROM "Subscription" s WHERE s."apiId" = a.id AND s."isActive"))
      AND (a."lastCheckedAt" IS NULL OR a."lastCheckedAt" < now() - make_interval(mins => greatest(a."checkEvery" - 3, 1)))`
  const apis = await db.api.findMany({
    where: { id: { in: due.map((r) => r.id) } },
    select: { id: true, slug: true, name: true, baseUrl: true, healthCheckUrl: true, statusPageUrl: true, currentStatus: true, source: true },
  })
  const results = await mapLimit(apis, CONCURRENCY, checkOne)

  const summary = { checked: 0, skipped: 0, failed: 0, byStatus: {}, opened: 0, resolved: 0 }
  for (const r of results) {
    if (r?.error) { summary.failed++; log('health', 'error', r.error.message); continue }
    if (r.skipped) { summary.skipped++; continue }
    summary.checked++
    summary.byStatus[r.status] = (summary.byStatus[r.status] || 0) + 1
    if (r.opened) summary.opened++
    if (r.resolved) summary.resolved++
  }
  await rollupDays()
  summary.statsUpdated = await recomputeStats()
  return summary
}
