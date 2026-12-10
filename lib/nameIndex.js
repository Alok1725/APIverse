/**
 * In-memory list of every API's name, refreshed every 10 minutes. Small (a few
 * hundred KB for thousands of APIs) and lets type-ahead suggestions and
 * "API named in the query" checks run without a database round trip.
 */
import { db } from './db'
import { logoDomain, categoryLabel } from './catalog'

const TTL_MS = 10 * 60 * 1000
let cache = { at: 0, rows: null, loading: null }

async function load() {
  const apis = await db.api.findMany({
    select: { slug: true, name: true, category: true, websiteUrl: true, docsUrl: true, baseUrl: true, monitored: true, isFeatured: true, popularity: true },
  })
  return apis.map((a) => {
    // Accents dropped, so "pokemon" matches "PokéAPI"
    const lower = a.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    return {
      id: a.slug,
      name: a.name,
      lower,
      compact: lower.replace(/[^a-z0-9]/g, ''),
      // "Twilio - Chat" and "Account API (ebay.com)" belong to a family
      family: lower.split(/ - | \(|: /)[0].trim(),
      isSub: / - | \(|: /.test(a.name),
      words: lower.split(/[^a-z0-9]+/).filter(Boolean),
      category: categoryLabel(a.category),
      domain: logoDomain(a),
      monitored: a.monitored,
      featured: a.isFeatured,
      popularity: a.popularity ?? 1e9,
    }
  })
}

export async function nameIndex() {
  if (cache.rows && Date.now() - cache.at < TTL_MS) return cache.rows
  cache.loading ??= load()
    .then((rows) => { cache = { at: Date.now(), rows, loading: null }; return rows })
    .catch((err) => { cache.loading = null; if (cache.rows) return cache.rows; throw err })
  return cache.loading
}

/** Names starting with the text first, then names with a word starting with it. */
export async function suggest(text, limit = 8) {
  const q = text.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (!q) return []
  const rows = await nameIndex()
  const qWords = q.split(/[^a-z0-9]+/).filter(Boolean)
  const qCompact = q.replace(/[^a-z0-9]/g, '')
  const scored = []
  for (const r of rows) {
    let tier
    // "open w" and "openw" both reach OpenWeatherMap
    if (r.lower.startsWith(q) || (qCompact && r.compact.startsWith(qCompact))) tier = 0
    else if (qWords.length && qWords.every((w) => r.words.some((x) => x.startsWith(w)))) tier = 1
    else continue
    scored.push({ r, tier })
  }
  scored.sort((a, b) =>
    a.tier - b.tier ||
    a.r.popularity - b.r.popularity ||
    Number(a.r.isSub) - Number(b.r.isSub) ||
    a.r.name.length - b.r.name.length ||
    a.r.name.localeCompare(b.r.name))

  // At most two from one family, so "tw" shows Twilio and Twitter, not 40 Twilio services
  const perFamily = {}
  const out = []
  for (const { r } of scored) {
    if ((perFamily[r.family] = (perFamily[r.family] || 0) + 1) > 2) continue
    out.push({ id: r.id, name: r.name, category: r.category, domain: r.domain, monitored: r.monitored })
    if (out.length >= limit) break
  }
  return out
}

/** Slugs of APIs with a word in the name starting with one of the terms (accent-insensitive), curated first. */
export async function nameContains(terms, limit = 20) {
  if (!terms.length) return []
  const rows = await nameIndex()
  const plainTerms = terms.map((t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).filter((t) => t.length > 2)
  return rows
    .filter((r) => plainTerms.some((t) => r.compact.startsWith(t) || r.words.some((w) => w.startsWith(t))))
    .sort((a, b) => a.popularity - b.popularity || Number(a.isSub) - Number(b.isSub))
    .slice(0, limit)
    .map((r) => r.id)
}

/** Slugs of APIs whose full name appears as words in the query ("stripe webhooks" → stripe). */
export async function namedIn(query) {
  const q = ` ${query.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `
  const rows = await nameIndex()
  return rows
    .filter((r) => {
      const n = r.lower.replace(/ api$/, '').replace(/[^a-z0-9]+/g, ' ').trim()
      return n.length > 2 && q.includes(` ${n} `)
    })
    .sort((a, b) => a.popularity - b.popularity || b.name.length - a.name.length)
    .slice(0, 5)
    .map((r) => r.id)
}
