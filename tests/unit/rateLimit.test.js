import { describe, it, expect, vi, afterEach } from 'vitest'
import { rateLimit, dailyLimit, clientKey } from '../../lib/rateLimit.js'

const req = (headers) => new Request('https://apiverse.test/api/x', { headers })

describe('clientKey: whose IP a request counts against', () => {
  it('uses CF-Connecting-IP, which Cloudflare sets and the client cannot override', () => {
    expect(clientKey(req({
      'cf-connecting-ip': '203.0.113.7',
      'x-forwarded-for': '1.1.1.1, 203.0.113.7',
      'x-real-ip': '2.2.2.2',
      'true-client-ip': '3.3.3.3',
    }))).toBe('203.0.113.7')
  })

  it('then True-Client-IP, then X-Real-IP', () => {
    expect(clientKey(req({ 'true-client-ip': '3.3.3.3', 'x-real-ip': '2.2.2.2' }))).toBe('3.3.3.3')
    expect(clientKey(req({ 'x-real-ip': '2.2.2.2', 'x-forwarded-for': '1.1.1.1' }))).toBe('2.2.2.2')
  })

  it('uses the first X-Forwarded-For entry only as a last resort', () => {
    expect(clientKey(req({ 'x-forwarded-for': ' 1.1.1.1 , 10.0.0.1' }))).toBe('1.1.1.1')
  })

  it('falls back to "local" with no IP headers (local development)', () => {
    expect(clientKey(req({}))).toBe('local')
  })
})

describe('rateLimit (in-memory Redis in tests)', () => {
  it('allows up to the limit in a window, then refuses', async () => {
    const key = `t-${Math.random()}`
    const results = []
    for (let i = 0; i < 4; i++) results.push(await rateLimit(key, 3, 60))
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false])
    expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0])
  })

  it('keeps separate counts per key', async () => {
    const a = `a-${Math.random()}`, b = `b-${Math.random()}`
    await rateLimit(a, 1, 60)
    expect((await rateLimit(a, 1, 60)).ok).toBe(false)
    expect((await rateLimit(b, 1, 60)).ok).toBe(true)
  })

  it('starts a new count in the next window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-06-01T10:00:05Z'))
      const key = `w-${Math.random()}`
      await rateLimit(key, 1, 60)
      expect((await rateLimit(key, 1, 60)).ok).toBe(false)
      vi.setSystemTime(new Date('2026-06-01T10:01:05Z'))
      expect((await rateLimit(key, 1, 60)).ok).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('dailyLimit counts per feature and user', async () => {
    const user = `u-${Math.random()}`
    expect((await dailyLimit('compose', user, 1)).ok).toBe(true)
    expect((await dailyLimit('compose', user, 1)).ok).toBe(false)
    expect((await dailyLimit('search', user, 1)).ok).toBe(true)
  })
})

describe('rateLimit when Redis is down', () => {
  afterEach(() => { vi.doUnmock('../../lib/redis'); vi.resetModules() })

  it('fails open rather than locking everyone out', async () => {
    vi.resetModules()
    vi.doMock('../../lib/redis', () => ({ redis: { incr: () => Promise.reject(new Error('down')), expire: async () => 0 } }))
    const { rateLimit: limited } = await import('../../lib/rateLimit.js')
    expect(await limited('k', 1, 60)).toEqual({ ok: true, count: 0, limit: 1, remaining: 1 })
  })
})
