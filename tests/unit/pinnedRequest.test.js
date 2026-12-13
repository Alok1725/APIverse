import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'node:http'
import { requestPinned } from '../../lib/netguard.js'

// A local server reached through a hostname that does not exist: a request can
// only succeed by connecting to the pinned address, never through DNS.
let server, port
const seen = []
beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body })
      if (req.url === '/redirect') { res.writeHead(302, { location: 'http://127.0.0.1/admin' }); return res.end() }
      if (req.url === '/big') return res.end('x'.repeat(100_000))
      if (req.url === '/hang') return // never answers
      res.setHeader('content-type', 'application/json')
      res.end('{"ok":true}')
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  port = server.address().port
})
afterAll(() => { server.closeAllConnections(); server.close() })

const pinned = { address: '127.0.0.1', family: 4 }
const url = (path) => `http://does-not-exist.example.test:${port}${path}`

describe('requestPinned', () => {
  it('connects to the pinned address, sending the real hostname as Host', async () => {
    const res = await requestPinned(url('/hello?x=1'), pinned)
    expect(res).toMatchObject({ status: 200, totalBytes: 11, truncated: false })
    expect(res.body.toString()).toBe('{"ok":true}')
    expect(res.headers['content-type']).toBe('application/json')
    expect(seen.at(-1)).toMatchObject({ method: 'GET', url: '/hello?x=1', headers: { host: `does-not-exist.example.test:${port}` } })
  })

  it('sends method, headers and body, and sets Content-Length itself', async () => {
    await requestPinned(url('/post'), pinned, { method: 'post', headers: { 'X-Key': 'k1', 'Content-Length': '999', Host: 'evil.internal', Connection: 'upgrade' }, body: '{"a":1}' })
    const last = seen.at(-1)
    expect(last).toMatchObject({ method: 'POST', body: '{"a":1}' })
    expect(last.headers).toMatchObject({ 'x-key': 'k1', 'content-length': '7', host: `does-not-exist.example.test:${port}` })
  })

  it('does not follow redirects', async () => {
    const before = seen.length
    const res = await requestPinned(url('/redirect'), pinned)
    expect(res.status).toBe(302)
    expect(res.headers.location).toBe('http://127.0.0.1/admin')
    expect(seen.length).toBe(before + 1)
  })

  it('stops reading at maxBytes', async () => {
    const res = await requestPinned(url('/big'), pinned, { maxBytes: 1000 })
    expect(res.body).toHaveLength(1000)
    expect(res.truncated).toBe(true)
    expect(res.totalBytes).toBeGreaterThanOrEqual(1000)
  })

  it('gives up after timeoutMs with an AbortError', async () => {
    await expect(requestPinned(url('/hang'), pinned, { timeoutMs: 150 })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rejects when nothing listens at the pinned address', async () => {
    await expect(requestPinned('http://does-not-exist.example.test:9/', pinned)).rejects.toMatchObject({ code: 'ECONNREFUSED' })
  })
})
