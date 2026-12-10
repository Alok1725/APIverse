/**
 * Catalog import: grows the catalog from two free, openly licensed directories.
 *
 *  - APIs.guru (https://apis.guru): ~2,500 OpenAPI specs. Each entry links its
 *    spec, so the Endpoints tab can list real endpoints.
 *  - public-apis (github.com/public-apis/public-apis): a community list of
 *    free public APIs with auth / HTTPS / CORS notes.
 *
 * Imported entries are listed and searchable but not health-checked
 * (monitored = false); the hand-curated APIs stay monitored. Re-running only
 * adds entries that are new since the last run.
 */
import { db, log, mapLimit } from '../lib/util.js'
import { registrableDomain } from './rank.js'

const APIS_GURU = 'https://api.apis.guru/v2/list.json'
const PUBLIC_APIS = 'https://raw.githubusercontent.com/public-apis/public-apis/master/README.md'

// Not developer APIs: DigiLocker document issuers (government departments)
const SKIP_PROVIDERS = new Set(['apisetu.gov.in'])

const GURU_CATEGORY = {
  financial: 'finance', payment: 'payments', ecommerce: 'ecommerce', security: 'security', cloud: 'cloud',
  hosting: 'cloud', location: 'maps', iot: 'iot', marketing: 'business', enterprise: 'business',
  machine_learning: 'ai', text: 'ai', developer_tools: 'devtools', backend: 'devtools', tools: 'devtools',
  transport: 'transport', open_data: 'data', messaging: 'messaging', telecom: 'messaging', email: 'email',
  media: 'media', entertainment: 'entertainment', search: 'search', social: 'social', analytics: 'analytics',
  monitoring: 'observability', storage: 'storage', education: 'education',
  collaboration: 'productivity', project_management: 'productivity', time_management: 'productivity',
  forms: 'productivity', support: 'productivity', customer_relation: 'productivity',
}

const PUBLIC_CATEGORY = {
  'Animals': 'entertainment', 'Anime': 'entertainment', 'Entertainment': 'entertainment', 'Games & Comics': 'entertainment',
  'Personality': 'entertainment', 'Music': 'media', 'Video': 'media', 'Photography': 'media', 'Art & Design': 'media',
  'Anti-Malware': 'security', 'Security': 'security', 'Authentication & Authorization': 'auth',
  'Blockchain': 'crypto', 'Cryptocurrency': 'crypto', 'Books': 'education', 'Dictionaries': 'education',
  'Business': 'business', 'Jobs': 'business', 'Calendar': 'productivity', 'Documents & Productivity': 'productivity',
  'Events': 'productivity', 'Cloud Storage & File Sharing': 'storage', 'Continuous Integration': 'devtools',
  'Development': 'devtools', 'Programming': 'devtools', 'Open Source Projects': 'devtools', 'Test Data': 'devtools',
  'Data Validation': 'devtools', 'URL Shorteners': 'devtools', 'Currency Exchange': 'finance', 'Finance': 'finance',
  'Text Analysis': 'ai', 'Machine Learning': 'ai', 'Email': 'email', 'Environment': 'weather', 'Weather': 'weather',
  'Food & Drink': 'food', 'Geocoding': 'maps', 'Government': 'government', 'Patent': 'government', 'Health': 'health',
  'News': 'news', 'Open Data': 'data', 'Phone': 'messaging', 'Science & Math': 'science', 'Shopping': 'ecommerce',
  'Social': 'social', 'Sports & Fitness': 'sports', 'Tracking': 'transport', 'Transportation': 'transport', 'Vehicle': 'transport',
}

/** "Stripe API" and "stripe" collide; so do "Open Weather Map" and "OpenWeatherMap". */
export const normName = (s) => String(s).toLowerCase().replace(/\bapi\b/g, '').replace(/[^a-z0-9]/g, '')

const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'api'

/** Markdown / HTML description → plain text. */
function plain(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>|]+/g, ' ')
    .replace(/&[a-z]+;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** First sentence or two, at most `max` characters, cut on a word. */
function summary(text, max = 240) {
  if (text.length <= max) return text
  const sentences = text.match(/[^.!?]+[.!?]+/g) || []
  let out = ''
  for (const s of sentences) {
    if ((out + s).length > max) break
    out += s
  }
  if (out.trim().length > 40) return out.trim()
  return text.slice(0, max).replace(/\s+\S*$/, '') + '…'
}

const stripTracking = (url) => {
  try {
    const u = new URL(url)
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^ref$/.test(k)) u.searchParams.delete(k)
    return u.toString()
  } catch {
    return null
  }
}

async function fetchText(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000), headers: { 'user-agent': 'APIverse-Monitor/1.0' } })
  if (!res.ok) throw new Error(`${url} HTTP ${res.status}`)
  return res.text()
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' }

/**
 * Spec titles are often document titles ("Foo API Documentation", "Api
 * Documentation (host.net)", "clickup20"). Turn them into product names;
 * null when the entry only points to a newer version.
 */
export function cleanTitle(title, provider) {
  let t = title.replace(/&(#?\w+);/g, (m, e) => ENTITIES[e.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim()
  if (/^use (a|the) .*instead$|deprecated/i.test(t)) return null
  const brand = provider.split('.')[0].replace(/^\w/, (c) => c.toUpperCase())
  // Titles that say nothing but "API docs": name it after the provider
  if (/^(api|apis|web api|rest api|api v\d+|developer documentation|(active|interactive) documentation\b.*|api (documentation|docs)\b.*)$/i.test(t)) return `${brand} API`
  if (/^[a-z]+\d+$/.test(t)) return `${brand} API` // "clickup20"
  const ns = t.match(/^OData Service for namespace ([\w.]+)$/i) // "microsoft.graph" → "Microsoft Graph API"
  if (ns) return `${ns[1].split('.').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')} API`
  t = t
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // markdown links
    .replace(/\s*\(https?:\/\/[^)]*\)/gi, '') // "(https://github.com/…)"
    .replace(/\[(v?\d[\w.]*)\]/gi, '$1') // "[v2]"
    .replace(/\s*[-–:]\s*(interactive )?swagger( ui)?( documentation)?$/i, '')
    .replace(/(?<=\S)\s+((openapi|rest|reference|public)\s+)?(documentation|specifications?)\b(\s+index)?/gi, '')
    .replace(/(?<=\bapi)\s+docs$/i, '')
    .replace(/\s*&\s*(?=[-–|])/, ' ')
    .replace(/\s*&\s*$/, '')
    .replace(/\s*[-–:|]\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  return t.length < 3 ? `${brand} API` : t
}

function fromApisGuru(list) {
  const rows = []
  const seen = new Set() // provider + title: Azure lists one title under many keys
  for (const [key, entry] of Object.entries(list)) {
    const provider = key.split(':')[0]
    if (SKIP_PROVIDERS.has(provider)) continue
    const v = entry.versions?.[entry.preferred]
    const info = v?.info
    if (!info?.title) continue
    const title = cleanTitle(info.title, provider)
    if (!title) continue
    // Class names from code generators ("ApiManagementClient") are not product names
    if (!/\s/.test(title) && /(Client|Service|Provider)$/.test(title)) continue
    const dedupe = `${provider}|${title.toLowerCase()}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)

    let cats = info['x-apisguru-categories'] || []
    if (typeof cats === 'string') cats = [cats]
    const category = cats.map((c) => GURU_CATEGORY[c]).find(Boolean) || 'other'
    const text = plain(info.description)
    rows.push({
      externalId: `apis.guru:${key}`,
      source: 'apis.guru',
      provider,
      name: title,
      description: summary(text) || `${title}, published by ${provider}.`,
      longDescription: text.length > 240 ? text.slice(0, 2000) : null,
      category,
      tags: [provider, ...cats.filter((c) => c.length > 1)].slice(0, 5),
      websiteUrl: v.externalDocs?.url || `https://${provider}`,
      docsUrl: v.externalDocs?.url || null,
      logoUrl: info['x-logo']?.url || null,
      openApiUrl: v.swaggerUrl || null,
    })
  }
  // Generic titles shared by several providers ("Account API") get the provider added
  const count = {}
  for (const r of rows) count[r.name.toLowerCase()] = (count[r.name.toLowerCase()] || 0) + 1
  for (const r of rows) if (count[r.name.toLowerCase()] > 1) r.name = `${r.name} (${r.provider})`
  return rows
}

function fromPublicApis(md) {
  const rows = []
  let section = null
  for (const line of md.split('\n')) {
    const h = line.match(/^### (.+)/)
    if (h) { section = h[1].trim(); continue }
    if (!section || section === 'APILayer APIs') continue
    const m = line.match(/^\|\s*\[([^\]]+)\]\(([^)]+)\)\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|/)
    if (!m) continue
    const [, name, link, desc, auth, https, cors] = m.map((x) => x.trim())
    const url = stripTracking(link)
    if (!url) continue
    const authLabel = auth.replace(/`/g, '').trim()
    rows.push({
      externalId: `public-apis:${slugify(name)}`,
      source: 'public-apis',
      name: name.trim(),
      description: summary(plain(desc)) || name,
      longDescription: null,
      category: PUBLIC_CATEGORY[section] || 'other',
      tags: [section.toLowerCase()].slice(0, 5),
      websiteUrl: url,
      docsUrl: url,
      logoUrl: null,
      openApiUrl: null,
      features: [
        authLabel && authLabel !== 'No' ? `Auth: ${authLabel}` : 'No auth required',
        /yes/i.test(https) ? 'HTTPS' : null,
        /yes/i.test(cors) ? 'CORS enabled' : null,
      ].filter(Boolean),
    })
  }
  return rows
}

const FILLER = new Set(['api', 'apis', 'rest', 'web', 'the', 'service', 'services', 'documentation', 'specification', 'reference', 'public', 'open', 'official', 'google', 'amazon', 'aws', 'microsoft', 'azure', 'platform', 'connect', 'and', 'for', 'of'])
const NOT_MAIN = /instead|deprecated|legacy|webhook|plugin|\bbeta\b|\buser api\b|publish/i
const words = (s, brand) => new Set(String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
  .filter((w) => w && !FILLER.has(w) && w !== brand && !/^v?\d+(\.\d+)*$/.test(w)))
const sameWords = (a, b) => a.size > 0 && a.size === b.size && [...a].every((x) => b.has(x))

/**
 * Gives APIs without a spec (hand-picked and public-apis entries) the
 * provider's published OpenAPI spec from APIs.guru, so their endpoints are
 * real instead of an AI draft. Strict on purpose: same provider domain AND
 * the same product name ("YouTube Data API" ↔ "YouTube Data API v3",
 * "AWS S3" ↔ service key s3), or, for an API named after the provider
 * ("Plaid", "Slack API"), the provider's one main spec. A wrong spec would be
 * worse than an AI draft that says it is one.
 */
export async function linkSpecs(list) {
  const byDomain = new Map()
  for (const [key, entry] of Object.entries(list)) {
    const [provider, service] = key.split(':')
    const v = entry.versions?.[entry.preferred]
    if (!v?.swaggerUrl || NOT_MAIN.test(v.info?.title || '')) continue
    const d = registrableDomain(`https://${provider}`)
    if (!byDomain.has(d)) byDomain.set(d, [])
    byDomain.get(d).push({ service, title: v.info.title, url: v.swaggerUrl })
  }
  const apis = await db.api.findMany({
    where: { source: { not: 'apis.guru' }, openApiUrl: null },
    select: { id: true, name: true, websiteUrl: true, docsUrl: true, baseUrl: true },
  })
  let linked = 0
  for (const a of apis) {
    const domains = [...new Set([a.websiteUrl, a.docsUrl, a.baseUrl].filter(Boolean).map(registrableDomain).filter(Boolean))]
    for (const d of domains) {
      const specs = byDomain.get(d)
      if (!specs) continue
      const brand = d.split('.')[0]
      const mine = words(a.name, brand)
      let pick = specs.find((s) => sameWords(mine, words(s.title, brand)) || (s.service && sameWords(mine, words(s.service.replace(/[-_.]/g, ' '), brand))))
      if (!pick && mine.size === 0) {
        const main = specs.filter((s) => words(s.title, '').has(brand))
        pick = main.find((s) => !s.service) || (specs.length === 1 ? main[0] : null)
      }
      if (pick) {
        await db.api.update({ where: { id: a.id }, data: { openApiUrl: pick.url } })
        linked++
        break
      }
    }
  }
  return linked
}

// Hosting platforms: their domain belongs to the host, not to the API's provider
const SHARED_HOSTS = new Set(['azurewebsites.net', 'herokuapp.com', 'appspot.com', 'github.io', 'gitlab.io', 'netlify.app', 'vercel.app', 'workers.dev', 'pages.dev', 'apache.org', 'service.gov.uk', 'amazonaws.com', 'cloudfunctions.net', 'web.app', 'firebaseapp.com', 'onrender.com', 'fly.dev', 'glitch.me', 'repl.co'])
const DOCS_PATHS = (d) => [`https://developer.${d}/`, `https://developers.${d}/`, `https://docs.${d}/`, `https://${d}/developers`, `https://${d}/docs`, `https://${d}/api`, `https://www.${d}/developers`, `https://www.${d}/docs`]

/** A page that is really just the homepage ("/", "/en-us"), a sign-in wall or a blog post is not documentation. */
function isDocsPage(url) {
  let u
  try { u = new URL(url) } catch { return false }
  if (/(^|\.)(accounts?|login|signin|auth)\./i.test(u.hostname) || /sign-?in|log-?in|\/auth\b|\/blog\//i.test(u.pathname + u.search)) return false
  const isDocsHost = /^(docs|developers?|dev|api)\./i.test(u.hostname)
  return isDocsHost || !/^\/([a-z]{2}(-[a-z]{2})?\/?)?$/i.test(u.pathname)
}

async function findDocsSite(domain) {
  for (const url of DOCS_PATHS(domain)) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; APIverse-Monitor/1.0)' } })
      res.body?.cancel()
      if (res.ok && /html/.test(res.headers.get('content-type') || '') && isDocsPage(res.url)) return res.url
    } catch { /* try the next address */ }
  }
  return null
}

/**
 * Many APIs.guru specs only name the provider's homepage. Look for the
 * provider's developer site at the usual addresses (developer., docs.,
 * /developers…) and store it as the docs link when one really answers.
 * One lookup per provider domain.
 */
export async function linkDocs() {
  const rows = await db.api.findMany({ where: { docsUrl: null, websiteUrl: { not: null } }, select: { id: true, websiteUrl: true } })
  const byDomain = new Map()
  for (const r of rows) {
    const d = registrableDomain(r.websiteUrl)
    if (!d || SHARED_HOSTS.has(d) || /\.(local|test|example)$/.test(d)) continue
    if (!byDomain.has(d)) byDomain.set(d, [])
    byDomain.get(d).push(r.id)
  }
  const domains = [...byDomain.keys()]
  const found = await mapLimit(domains, 12, (d) => findDocsSite(d).catch(() => null))
  let linked = 0
  for (let i = 0; i < domains.length; i++) {
    if (!found[i]) continue
    const r = await db.api.updateMany({ where: { id: { in: byDomain.get(domains[i]) }, docsUrl: null }, data: { docsUrl: found[i] } })
    linked += r.count
  }
  return { domains: domains.length, docsLinked: linked }
}

export async function importJob() {
  const [guruRaw, publicRaw] = await Promise.allSettled([fetchText(APIS_GURU), fetchText(PUBLIC_APIS)])
  const candidates = []
  const errors = []
  const guruList = guruRaw.status === 'fulfilled' ? JSON.parse(guruRaw.value) : null
  if (guruList) candidates.push(...fromApisGuru(guruList))
  else errors.push(`apis.guru: ${guruRaw.reason.message}`)
  if (publicRaw.status === 'fulfilled') candidates.push(...fromPublicApis(publicRaw.value))
  else errors.push(`public-apis: ${publicRaw.reason.message}`)

  const existing = await db.api.findMany({ select: { id: true, slug: true, name: true, source: true, externalId: true, openApiUrl: true, websiteUrl: true, docsUrl: true } })
  const slugs = new Set(existing.map((a) => a.slug))
  const ids = new Set(existing.map((a) => a.externalId).filter(Boolean))
  const byName = new Map(existing.map((a) => [normName(a.name), a]))

  const fresh = []
  let linkedSpecs = 0
  let duplicates = 0
  for (const c of candidates) {
    if (ids.has(c.externalId)) continue
    const n = normName(c.name)
    const same = n.length > 1 && byName.get(n)
    if (same) {
      duplicates++
      // A curated API gets the directory's spec when the provider matches
      if (same.source === 'curated' && !same.openApiUrl && c.openApiUrl && c.provider) {
        const host = [same.websiteUrl, same.docsUrl].filter(Boolean).map((u) => { try { return new URL(u).hostname } catch { return '' } })
        if (host.some((h) => h === c.provider || h.endsWith('.' + c.provider))) {
          await db.api.update({ where: { id: same.id }, data: { openApiUrl: c.openApiUrl } })
          same.openApiUrl = c.openApiUrl
          linkedSpecs++
        }
      }
      continue
    }
    let slug = slugify(c.name)
    for (let i = 2; slugs.has(slug); i++) slug = `${slugify(c.name).slice(0, 56)}-${i}`
    slugs.add(slug)
    ids.add(c.externalId)
    byName.set(n, { name: c.name, source: c.source })

    const data = { ...c, slug, features: c.features || [], pricing: {}, monitored: false }
    delete data.provider // only used for matching above
    fresh.push(data)
  }

  let created = 0
  for (let i = 0; i < fresh.length; i += 500) {
    const res = await db.api.createMany({ data: fresh.slice(i, i + 500), skipDuplicates: true })
    created += res.count
    log('import', `created ${created}/${fresh.length}`)
  }

  if (guruList) linkedSpecs += await linkSpecs(guruList)
  const docs = await linkDocs()
  return {
    docsLinked: docs.docsLinked,
    candidates: candidates.length,
    created,
    duplicates,
    linkedSpecs,
    total: await db.api.count(),
    ...(errors.length ? { errors } : {}),
  }
}
