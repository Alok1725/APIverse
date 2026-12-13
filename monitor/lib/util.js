import { PrismaClient } from '@prisma/client'

/**
 * Enough pooled connections for the parallel health checks (MONITOR_CONCURRENCY):
 * Prisma's default (2 × CPUs + 1) would queue their writes, and each write
 * crosses the ocean (GitHub's US runners → Supabase in Mumbai).
 */
export function monitorDbUrl() {
  try {
    const url = new URL(process.env.DATABASE_URL)
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', String(Number(process.env.MONITOR_CONCURRENCY || 16)))
    return url.toString()
  } catch {
    return undefined // no or unusual URL: let Prisma read the environment itself
  }
}

export const db = globalThis.__monitorDb ?? (globalThis.__monitorDb = new PrismaClient({ datasourceUrl: monitorDbUrl() }))

/** Run `fn` over `items` with at most `limit` in flight. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      try { results[i] = await fn(items[i], i) } catch (err) { results[i] = { error: err } }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

const SEVERITY = { OPERATIONAL: 0, MAINTENANCE: 1, DEGRADED: 2, DOWN: 3 }
/** The more severe of two statuses (nulls ignored). */
export function worst(a, b) {
  if (!a) return b
  if (!b) return a
  return SEVERITY[a] >= SEVERITY[b] ? a : b
}

export const log = (job, ...args) => console.log(`[monitor:${job}]`, ...args)
