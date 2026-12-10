/**
 * Builds data/domain-ranks.json: the popularity rank of every provider domain
 * in the catalog (plus the top 10,000 domains, for future imports).
 *
 * Takes one or more free top-1M lists ("rank,host" CSV). A domain's rank is
 * the best rank of any of its hostnames in any list, so api.stripe.com counts
 * for stripe.com.
 *
 *   curl -L -o umbrella.zip http://s3-us-west-1.amazonaws.com/umbrella-static/top-1m.csv.zip   # Cisco Umbrella (DNS traffic)
 *   curl -L -o tranco.zip https://tranco-list.eu/top-1m.csv.zip                               # Tranco (slow download)
 *   node --env-file=.env.local scripts/build-domain-ranks.mjs umbrella.csv [tranco.csv]
 *
 * The result is committed and refreshed occasionally; popularity changes slowly.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { registrableDomain } from '../monitor/jobs/rank.js'

const { PrismaClient } = createRequire(import.meta.url)('@prisma/client')
const files = process.argv.slice(2)
if (!files.length) { console.error('usage: node scripts/build-domain-ranks.mjs <list.csv> [more.csv]'); process.exit(1) }

const rank = new Map()
for (const file of files) {
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const i = line.indexOf(',')
    const r = Number(line.slice(0, i))
    if (i <= 0 || !r) continue
    const domain = registrableDomain(`http://${line.slice(i + 1).trim()}`)
    if (domain && (!rank.has(domain) || r < rank.get(domain))) rank.set(domain, r)
  }
}

const db = new PrismaClient()
const apis = await db.api.findMany({ select: { source: true, tags: true, websiteUrl: true, docsUrl: true, baseUrl: true } })
await db.$disconnect()

const wanted = new Set()
for (const a of apis) {
  for (const u of [a.websiteUrl, a.docsUrl, a.baseUrl]) { const d = u && registrableDomain(u); if (d) wanted.add(d) }
  if (a.source === 'apis.guru' && a.tags?.[0]) wanted.add(a.tags[0])
}

const out = {}
for (const [d, r] of rank) if (r <= 10_000 || wanted.has(d)) out[d] = r
const sorted = Object.fromEntries(Object.entries(out).sort((x, y) => x[1] - y[1]))
writeFileSync(new URL('../data/domain-ranks.json', import.meta.url), JSON.stringify(sorted))
console.log(`catalog domains: ${wanted.size}, ranked: ${[...wanted].filter((d) => rank.has(d)).length}, written: ${Object.keys(sorted).length}`)
