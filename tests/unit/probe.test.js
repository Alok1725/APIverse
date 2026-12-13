import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'node:http'
import { probe, probeWithRetry } from '../../monitor/lib/probe.js'

// A local server stands in for the APIs being monitored: no internet needed.
let server, base
beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/ok') return res.end('{"ok":true}')
    if (req.url === '/missing') { res.statusCode = 404; return res.end() }
    if (req.url === '/broken') { res.statusCode = 503; return res.end() }
    if (req.url === '/agent') return res.end(req.headers['user-agent'])
    // /hang: never answers
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => { server.closeAllConnections(); server.close() })

describe('probe', () => {
  it('reports a 200 as up, with timings', async () => {
    const r = await probe(`${base}/ok`)
    expect(r).toMatchObject({ ok: true, statusCode: 200 })
    expect(r.totalMs).toBeGreaterThanOrEqual(0)
    expect(r.cert).toBeUndefined()
  })

  it('counts a 4xx as reachable (the API answered)', async () => {
    expect(await probe(`${base}/missing`)).toMatchObject({ ok: true, statusCode: 404 })
  })

  it('counts a 5xx as down', async () => {
    expect(await probe(`${base}/broken`)).toMatchObject({ ok: false, statusCode: 503 })
  })

  it('times out a server that never answers', async () => {
    const r = await probe(`${base}/hang`, { timeoutMs: 150 })
    expect(r).toMatchObject({ ok: false, error: 'timeout after 150ms' })
  })

  it('reports a refused connection', async () => {
    const r = await probe('http://127.0.0.1:9/')
    expect(r.ok).toBe(false)
    expect(r.error).toBe('ECONNREFUSED')
  })

  it('reports an invalid URL without throwing', async () => {
    expect(await probe('not a url')).toEqual({ ok: false, totalMs: 0, error: 'invalid url' })
  })
})

describe('probeWithRetry', () => {
  it('returns the first result when it is up', async () => {
    const r = await probeWithRetry(`${base}/ok`)
    expect(r.ok).toBe(true)
    expect(r.retried).toBeUndefined()
  })

  it('retries once and marks a second failure as retried', async () => {
    const r = await probeWithRetry(`${base}/broken`)
    expect(r).toMatchObject({ ok: false, statusCode: 503, retried: true })
  }, 10_000)
})
