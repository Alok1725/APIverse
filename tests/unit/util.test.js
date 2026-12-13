import { describe, it, expect, afterEach } from 'vitest'
// Importing util creates a Prisma client, but Prisma only connects on the first query: none here.
import { mapLimit, worst, monitorDbUrl } from '../../monitor/lib/util.js'

describe('mapLimit', () => {
  it('keeps results in input order', async () => {
    const out = await mapLimit([30, 10, 20], 3, (ms, i) => new Promise((r) => setTimeout(() => r(i), ms)))
    expect(out).toEqual([0, 1, 2])
  })

  it('never runs more than `limit` at once', async () => {
    let inFlight = 0, peak = 0
    await mapLimit(Array.from({ length: 20 }, (_, i) => i), 4, async () => {
      peak = Math.max(peak, ++inFlight)
      await new Promise((r) => setTimeout(r, 2))
      inFlight--
    })
    expect(peak).toBe(4)
  })

  it('records a failure in its slot and carries on', async () => {
    const out = await mapLimit([1, 2, 3], 2, async (n) => { if (n === 2) throw new Error('bad'); return n * 10 })
    expect(out[0]).toBe(10)
    expect(out[1].error.message).toBe('bad')
    expect(out[2]).toBe(30)
  })

  it('handles an empty list and a limit larger than the list', async () => {
    expect(await mapLimit([], 5, async () => 1)).toEqual([])
    expect(await mapLimit([1], 50, async (n) => n)).toEqual([1])
  })
})

describe('worst', () => {
  it.each([
    ['OPERATIONAL', 'DOWN', 'DOWN'],
    ['DEGRADED', 'OPERATIONAL', 'DEGRADED'],
    ['MAINTENANCE', 'DEGRADED', 'DEGRADED'],
    ['DOWN', 'MAINTENANCE', 'DOWN'],
    [null, 'DEGRADED', 'DEGRADED'],
    ['OPERATIONAL', null, 'OPERATIONAL'],
    [null, null, null],
  ])('worst(%s, %s) = %s', (a, b, expected) => {
    expect(worst(a, b)).toBe(expected)
  })
})

describe('monitorDbUrl: pool size for the parallel health checks', () => {
  const saved = { url: process.env.DATABASE_URL, conc: process.env.MONITOR_CONCURRENCY }
  afterEach(() => {
    process.env.DATABASE_URL = saved.url
    if (saved.conc === undefined) delete process.env.MONITOR_CONCURRENCY
    else process.env.MONITOR_CONCURRENCY = saved.conc
  })

  it('adds connection_limit=16 when the URL has none, keeping other parameters', () => {
    delete process.env.MONITOR_CONCURRENCY
    process.env.DATABASE_URL = 'postgresql://u:p@db.example.com:6543/postgres?pgbouncer=true'
    const url = new URL(monitorDbUrl())
    expect(url.searchParams.get('connection_limit')).toBe('16')
    expect(url.searchParams.get('pgbouncer')).toBe('true')
  })

  it('follows MONITOR_CONCURRENCY', () => {
    process.env.MONITOR_CONCURRENCY = '8'
    process.env.DATABASE_URL = 'postgresql://u:p@db.example.com:6543/postgres'
    expect(new URL(monitorDbUrl()).searchParams.get('connection_limit')).toBe('8')
  })

  it('leaves an explicit connection_limit alone', () => {
    process.env.DATABASE_URL = 'postgresql://u:p@db.example.com:6543/postgres?connection_limit=3'
    expect(new URL(monitorDbUrl()).searchParams.get('connection_limit')).toBe('3')
  })

  it('returns undefined for a missing URL, so Prisma reads the environment itself', () => {
    delete process.env.DATABASE_URL
    expect(monitorDbUrl()).toBeUndefined()
  })
})
