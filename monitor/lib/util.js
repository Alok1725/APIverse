import { PrismaClient } from '@prisma/client'

export const db = globalThis.__monitorDb ?? (globalThis.__monitorDb = new PrismaClient())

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
