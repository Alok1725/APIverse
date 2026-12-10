/**
 * Rank job: orders the catalog by popularity and decides what is monitored.
 *
 * Popularity = web traffic rank of the provider's domain (Tranco top sites,
 * stored for the catalog's domains in data/domain-ranks.json), with:
 *  - hand-picked (curated) APIs boosted; imported ones without the provider's
 *    brand in their name lowered (obscure sub-services of big providers),
 *  - providers spread out: the k-th API of the same provider ranks (k+1)² times
 *    lower, so the front page shows many providers, not 50 AWS services.
 *
 * Monitoring tiers (free-tier budget: ~500 APIs, see README):
 *  - curated APIs + the next MONITOR_TOP most popular: checked every 15 min
 *  - the next MONITOR_SECOND: checked hourly
 *  - everything else: listed only (checked once someone saves or follows it)
 * Imported APIs only get a slot if their address answers (see qualify); they get a probe URL (from their OpenAPI spec, else their
 * website) and, when the provider has one, their official status page.
 */
import { readFileSync } from 'node:fs'
import { db, log, mapLimit } from '../lib/util.js'
import { endpointsFromSpec } from '../../lib/openapi.js'
import { probe } from '../lib/probe.js'

const TOP = Number(process.env.MONITOR_TOP || 150)
const SECOND = Number(process.env.MONITOR_SECOND || 250)
const UNRANKED = 1_500_000

// Loaded on first use, so other jobs still start if the file is missing
let RANKS
function ranks() {
  if (!RANKS) {
    try { RANKS = JSON.parse(readFileSync(new URL('../../data/domain-ranks.json', import.meta.url), 'utf8')) } catch { RANKS = {} }
  }
  return RANKS
}

/** "developers.google.com" → "google.com", "api.example.co.uk" → "example.co.uk" */
export function registrableDomain(url) {
  let host
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, '') } catch { return null }
  const parts = host.split('.')
  if (parts.length <= 2) return host
  const sld = parts[parts.length - 2]
  const tld = parts[parts.length - 1]
  const take = tld.length === 2 && ['co', 'com', 'org', 'net', 'gov', 'ac', 'edu'].includes(sld) ? 3 : 2
  return parts.slice(-take).join('.')
}

function domainOf(api) {
  for (const u of [api.websiteUrl, api.docsUrl, api.baseUrl]) {
    const d = u && registrableDomain(u)
    if (d && ranks()[d]) return d
  }
  // apis.guru entries carry the provider domain as their first tag
  const tag = api.source === 'apis.guru' && api.tags?.[0]
  if (tag && ranks()[tag]) return tag
  return (api.websiteUrl && registrableDomain(api.websiteUrl)) || tag || null
}

const isSub = (name) => / - | \(|: /.test(name)

async function findStatusPage(domain) {
  if (!domain) return null
  const base = `https://status.${domain}`
  try {
    const res = await fetch(`${base}/api/v2/summary.json`, { signal: AbortSignal.timeout(6000), headers: { 'user-agent': 'APIverse-Monitor/1.0' } })
    if (!res.ok) return null
    const data = await res.json()
    return data?.status?.indicator ? base : null
  } catch {
    return null
  }
}

const PLACEHOLDER_HOST = /(^|\.)(local|localhost|test|example|invalid|internal|lan)$|^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.)/i
const QUALIFY_TIMEOUT_MS = 8000
const SLOW_MS = Number(process.env.MONITOR_SLOW_MS || 3000)

/** Absolute public http(s) URL without template placeholders, https first; else null. */
function usableUrls(url) {
  if (!url || /[{}<>]|YOUR_/i.test(url)) return []
  let u
  try { u = new URL(url) } catch { return [] }
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') || PLACEHOLDER_HOST.test(u.hostname)) return []
  if (u.protocol === 'https:') return [u.href]
  const secure = new URL(u.href); secure.protocol = 'https:'
  return [secure.href, u.href]
}

/**
 * An API is only monitored if its address actually answers: a response below
 * 500 within the slow threshold. Placeholder hosts, relative paths, dead
 * domains and very slow pages would otherwise show up as false outages.
 * Returns { url, spec } or null.
 */
async function qualify(api) {
  if (api.monitored && api.healthCheckUrl && api.currentStatus === 'OPERATIONAL') return { url: api.healthCheckUrl }
  const tried = new Set()
  const attempt = async (raw) => {
    for (const url of usableUrls(raw)) {
      if (tried.has(url)) continue
      tried.add(url)
      const r = await probe(url, { timeoutMs: QUALIFY_TIMEOUT_MS })
      if (r.ok && r.totalMs <= SLOW_MS) return url
    }
    return null
  }
  // A URL that is failing now goes last: another address of the same API may answer
  const failing = api.currentStatus === 'DOWN' ? api.healthCheckUrl : null
  for (const u of usableUrls(failing)) tried.add(u)
  let url = (failing ? null : await attempt(api.healthCheckUrl)) || (await attempt(api.baseUrl))
  let spec = null
  if (!url && api.openApiUrl) {
    try { spec = await endpointsFromSpec(api.openApiUrl) } catch { /* spec unreachable */ }
    url = await attempt(spec?.baseUrl)
  }
  // Docs sites often block bots; the provider's api. host is a better signal
  if (!url && api.domain) url = await attempt(`https://api.${api.domain}/`)
  url = url || (await attempt(api.websiteUrl))
  if (!url && failing) {
    for (const u of usableUrls(failing)) tried.delete(u)
    url = await attempt(failing)
  }
  // Nothing answers, but it worked most of the last 30 days: a real outage,
  // keep monitoring it so the outage is visible
  if (!url && failing && api.uptime30d >= 50) url = failing
  return url ? { url, spec } : null
}

/** Store the probe URL that passed, the spec's endpoints and the status page. */
async function prepare(api, q) {
  const data = {}
  if (api.healthCheckUrl !== q.url) data.healthCheckUrl = q.url
  try {
    const spec = q.spec || (api.openApiUrl && !(await db.endpoint.count({ where: { apiId: api.id } })) ? await endpointsFromSpec(api.openApiUrl) : null)
    if (spec?.baseUrl && usableUrls(spec.baseUrl).length && !api.baseUrl) data.baseUrl = spec.baseUrl
    if (spec?.endpoints?.length && !(await db.endpoint.count({ where: { apiId: api.id } }))) {
      await db.endpoint.createMany({
        data: spec.endpoints.map((ep) => ({ apiId: api.id, method: ep.method, path: ep.path, name: ep.name, description: ep.description, parameters: ep.parameters, requiresAuth: ep.requiresAuth })),
      })
    }
  } catch { /* spec unreachable */ }
  if (!api.statusPageUrl) {
    const page = await findStatusPage(api.domain)
    if (page) data.statusPageUrl = page
  }
  if (Object.keys(data).length) await db.api.update({ where: { id: api.id }, data })
  return data
}

/** Remove health data recorded for APIs that are no longer monitored (false outages from bad probe URLs). */
async function forgetUnmonitored(ids) {
  if (!ids.length) return 0
  await db.incident.deleteMany({ where: { apiId: { in: ids } } })
  await db.healthLog.deleteMany({ where: { apiId: { in: ids } } })
  await db.healthDaily.deleteMany({ where: { apiId: { in: ids } } })
  const r = await db.api.updateMany({
    where: { id: { in: ids } },
    data: { currentStatus: 'UNKNOWN', lastCheckedAt: null, uptime30d: null, uptime90d: null, avgLatency: null, p95Latency: null },
  })
  return r.count
}

/**
 * Google keeps a public directory of the APIs it currently serves. A Google
 * entry missing from it has been shut down or replaced (Google+, Glass
 * Mirror, Cloud IoT…), yet googleapis.com still answers its old address with
 * a 404, which would read as "up". Returns the live API names, or null when
 * the directory can't be read (then nothing is excluded).
 */
async function liveGoogleApis() {
  try {
    const res = await fetch('https://www.googleapis.com/discovery/v1/apis', { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) return null
    const names = new Set((await res.json()).items?.map((i) => i.name))
    return names.size > 100 ? names : null
  } catch {
    return null
  }
}

export async function rankJob() {
  if (!Object.keys(ranks()).length) return { skipped: 'data/domain-ranks.json missing (see scripts/build-domain-ranks.mjs)' }
  const apis = await db.api.findMany({
    select: { id: true, name: true, source: true, tags: true, websiteUrl: true, docsUrl: true, baseUrl: true, healthCheckUrl: true, statusPageUrl: true, openApiUrl: true, monitored: true, currentStatus: true, uptime30d: true, externalId: true },
  })

  const google = await liveGoogleApis()
  // Score: domain rank, curated boost, then spread repeats of one provider
  const byDomain = new Map()
  for (const a of apis) {
    const gname = a.externalId?.match(/^apis\.guru:googleapis\.com:([^:]+)/)?.[1]
    a.retired = !!(google && gname && !google.has(gname))
    a.domain = domainOf(a)
    // Imported entries whose name lacks the provider's brand ("portal", "Relay",
    // "Web Search Client") are usually obscure sub-services of big providers
    const brand = a.domain?.split('.')[0]
    a.branded = !!brand && brand.length > 2 && a.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(brand)
    a.base = (ranks()[a.domain] || UNRANKED) * (a.source === 'curated' ? 0.25 : a.branded ? 1 : 10) * (a.retired ? 1000 : 1)
    const key = a.domain || a.id
    if (!byDomain.has(key)) byDomain.set(key, [])
    byDomain.get(key).push(a)
  }
  for (const group of byDomain.values()) {
    group.sort((x, y) =>
      Number(y.source === 'curated') - Number(x.source === 'curated') ||
      Number(y.branded) - Number(x.branded) ||
      Number(isSub(x.name)) - Number(isSub(y.name)) ||
      Number(!!y.openApiUrl) - Number(!!x.openApiUrl) ||
      x.name.length - y.name.length)
    group.forEach((a, k) => { a.score = a.base * (k + 1) ** 2 })
  }
  apis.sort((x, y) => x.score - y.score || x.name.localeCompare(y.name))
  apis.forEach((a, i) => { a.popularity = i + 1 })

  // Tiers: curated always; then the most popular imported ones whose address
  // answers. Candidates are checked in popularity order, a batch at a time,
  // until both tiers are full; one that fails gives its slot to the next.
  const candidates = apis.filter((a) => a.source !== 'curated' && !a.retired && a.base < UNRANKED)
  const qualified = []
  let rejected = 0
  for (let i = 0; i < candidates.length && qualified.length < TOP + SECOND; i += 48) {
    const batch = candidates.slice(i, i + 48)
    const results = await mapLimit(batch, 16, (a) => qualify(a).catch(() => null))
    batch.forEach((a, j) => { if (results[j]) { a.q = results[j]; qualified.push(a) } else rejected++ })
    log('rank', `checked ${Math.min(i + 48, candidates.length)} candidates, ${qualified.length} qualified`)
  }
  const tier1 = new Set(qualified.slice(0, TOP).map((a) => a.id))
  const tier2 = new Set(qualified.slice(TOP, TOP + SECOND).map((a) => a.id))
  for (const a of apis) {
    if (a.source === 'curated' || tier1.has(a.id)) { a.nextMonitored = true; a.checkEvery = 15 }
    else if (tier2.has(a.id)) { a.nextMonitored = true; a.checkEvery = 60 }
    else { a.nextMonitored = false; a.checkEvery = 15 }
  }

  // One statement for all ranks and tiers
  await db.$executeRaw`
    UPDATE "Api" a SET popularity = v.p, monitored = v.m, "checkEvery" = v.e
    FROM (SELECT unnest(${apis.map((a) => a.id)}::text[]) AS id,
                 unnest(${apis.map((a) => a.popularity)}::int[]) AS p,
                 unnest(${apis.map((a) => a.nextMonitored)}::bool[]) AS m,
                 unnest(${apis.map((a) => a.checkEvery)}::int[]) AS e) v
    WHERE a.id = v.id`

  // Qualified APIs: store the URL that answered, endpoints and status page
  const toPrepare = qualified.filter((a) => a.nextMonitored && (!a.monitored || a.healthCheckUrl !== a.q.url))
  log('rank', `preparing ${toPrepare.length} APIs`)
  const prepared = await mapLimit(toPrepare, 8, (a) => prepare(a, a.q).catch(() => ({})))
  const statusPages = prepared.filter((p) => p?.statusPageUrl).length

  // Dropped imported APIs nobody follows: clear the health data they collected
  const dropped = apis.filter((a) => a.monitored && !a.nextMonitored && a.source !== 'curated').map((a) => a.id)
  const followed = dropped.length
    ? new Set((await db.$queryRaw`
        SELECT DISTINCT "apiId" AS id FROM "SavedApi" WHERE "apiId" = ANY(${dropped}::text[])
        UNION SELECT DISTINCT "apiId" FROM "Subscription" WHERE "isActive" AND "apiId" = ANY(${dropped}::text[])`).map((r) => r.id))
    : new Set()
  const cleared = await forgetUnmonitored(dropped.filter((id) => !followed.has(id)))

  return {
    ranked: apis.length,
    monitored: apis.filter((a) => a.nextMonitored).length,
    tier15min: apis.filter((a) => a.nextMonitored && a.checkEvery === 15).length,
    tierHourly: tier2.size,
    retiredGoogleApis: google ? apis.filter((a) => a.retired).length : 'directory unavailable',
    candidatesRejected: rejected,
    prepared: toPrepare.length,
    droppedCleared: cleared,
    statusPagesFound: statusPages,
    top10: apis.slice(0, 10).map((a) => a.name),
  }
}
