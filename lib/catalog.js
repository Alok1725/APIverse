/**
 * Shared server-side helpers for the API catalog.
 */
import { db } from './db'
import { auth } from '@/auth'

// Legacy short slugs used by old links → catalog slugs
const SLUG_ALIASES = {
  googlemaps: 'google-maps',
  gemini: 'google-gemini',
  github: 'github-api',
  firebase: 'firebase-realtime',
}

export function resolveSlug(slug) {
  return SLUG_ALIASES[slug] || slug
}

export function findApi(slug, args = {}) {
  return db.api.findUnique({ where: { slug: resolveSlug(slug) }, ...args })
}

/** Domain used to fetch the API's logo (favicon), e.g. "stripe.com". */
export function logoDomain(api) {
  const url = api.websiteUrl || api.docsUrl || api.baseUrl
  if (!url) return null
  try {
    const host = new URL(url).hostname.replace(/^www\./, '')
    // developer.paypal.com → paypal.com, developers.google.com → google.com
    return host.replace(/^(developers?|docs|api|console)\./, '')
  } catch {
    return null
  }
}

export const CATEGORY_LABELS = {
  payments: 'Payments', auth: 'Auth', email: 'Email', sms: 'Messaging', messaging: 'Messaging',
  ai: 'AI & ML', 'ai-ml': 'AI & ML', maps: 'Maps', storage: 'Storage', database: 'Databases',
  search: 'Search', analytics: 'Analytics', devtools: 'Dev tools', social: 'Social', finance: 'Finance',
  cms: 'CMS', media: 'Media', observability: 'Observability', weather: 'Weather & Geo', geo: 'Weather & Geo',
  translation: 'Translation', ecommerce: 'E-commerce', communication: 'Messaging',
  cloud: 'Cloud', data: 'Open data', government: 'Government', entertainment: 'Entertainment', health: 'Health',
  science: 'Science', transport: 'Transport', security: 'Security', sports: 'Sports', food: 'Food & drink',
  news: 'News', education: 'Education', business: 'Business', crypto: 'Crypto', iot: 'IoT',
  productivity: 'Productivity', other: 'Other',
}

export function categoryLabel(c) {
  return CATEGORY_LABELS[c] || (c ? c.charAt(0).toUpperCase() + c.slice(1) : 'Other')
}

/** Compact card shape used by lists (Discover, search, dashboard). */
export function toCard(api) {
  const ratings = api.reviews || []
  return {
    id: api.slug,
    name: api.name,
    category: api.category,
    categoryLabel: categoryLabel(api.category),
    desc: api.description,
    tags: (api.tags || []).slice(0, 3),
    domain: logoDomain(api),
    status: (api.currentStatus || 'UNKNOWN').toLowerCase(),
    uptime: api.uptime30d ?? null,
    latency: api.avgLatency ?? null,
    lastCheckedAt: api.lastCheckedAt ?? null,
    rating: ratings.length ? Math.round((ratings.reduce((s, r) => s + r.rating, 0) / ratings.length) * 10) / 10 : null,
    reviewCount: ratings.length,
    pricing: api.pricing?.model ?? null,
    isFeatured: !!api.isFeatured,
    monitored: api.monitored !== false,
    popularity: api.popularity ?? null,
  }
}

export const CARD_SELECT = {
  slug: true, name: true, category: true, description: true, tags: true,
  websiteUrl: true, docsUrl: true, baseUrl: true,
  currentStatus: true, uptime30d: true, avgLatency: true, lastCheckedAt: true,
  pricing: true, isFeatured: true, monitored: true, source: true, popularity: true,
  reviews: { select: { rating: true } },
}

/** Current user's DB row (created on first use for OAuth sessions), or null. */
export async function currentUser() {
  const session = await auth()
  const email = session?.user?.email?.toLowerCase()
  if (!email) return null
  return db.user.upsert({
    where: { email },
    update: {},
    create: { email, name: session.user.name || email.split('@')[0], image: session.user.image, emailVerified: new Date() },
  })
}

/** Daily health buckets for the last `days` days, per API: [{ day, checks, up, down, degraded, uptime, status }]. */
export async function dailyBuckets(apiIds, days = 30) {
  if (!apiIds.length) return {}
  // One row per API per day from the monitor's rollups (HealthDaily)
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
  const rows = await db.healthDaily.findMany({
    where: { apiId: { in: apiIds }, day: { gte: since } },
    select: { apiId: true, day: true, checks: true, down: true, degraded: true, latency: true },
  })

  const byApi = {}
  for (const r of rows) (byApi[r.apiId] ??= {})[r.day] = r

  const out = {}
  for (const id of apiIds) {
    out[id] = Array.from({ length: days }, (_, i) => {
      const d = new Date(Date.now() - (days - 1 - i) * 86400000)
      const day = d.toISOString().slice(0, 10)
      const r = byApi[id]?.[day]
      if (!r) return { day, checks: 0, status: 'nodata', uptime: null, latency: null }
      const uptime = Math.round(((r.checks - r.down) / r.checks) * 10000) / 100
      const status = r.down > 0 ? 'down' : r.degraded > 0 ? 'degraded' : 'operational'
      return { day, checks: r.checks, down: r.down, degraded: r.degraded, uptime, status, latency: r.latency }
    })
  }
  return out
}
