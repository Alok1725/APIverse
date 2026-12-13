import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { resetDb, makeUser, jsonRequest, db } from './helpers.js'

// The proxy asks auth() who is signed in; tests decide
const session = vi.hoisted(() => ({ current: null }))
vi.mock('../../auth.js', () => ({ auth: async () => session.current }))
const proxy = (await import('../../app/api/proxy/route.js')).POST
const unsubscribe = await import('../../app/api/unsubscribe/route.js')

const callProxy = async (body) => {
  const res = await proxy(jsonRequest('/api/proxy', body))
  return { status: res.status, body: await res.json() }
}

describe('playground proxy', () => {
  beforeEach(() => { session.current = { user: { id: 'u1', email: `p${Math.random()}@example.com` } } })
  afterEach(() => vi.restoreAllMocks())

  it('needs a signed-in user', async () => {
    session.current = null
    expect((await callProxy({ url: 'https://8.8.8.8/' })).status).toBe(401)
  })

  it('a session waiting for its 2FA code counts as signed out', async () => {
    session.current = { mfaPending: true, user: null }
    expect((await callProxy({ url: 'https://8.8.8.8/' })).status).toBe(401)
  })

  it.each([
    'http://127.0.0.1:3000/api/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/',
    'http://[::1]/',
    'http://localhost:4100/',
    'http://[64:ff9b::7f00:1]/',
  ])('refuses the internal address %s without fetching it', async (url) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    expect(await callProxy({ url })).toEqual({ status: 403, body: { error: 'Requests to private or internal addresses are not allowed' } })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each([['file:///etc/passwd'], ['ftp://8.8.8.8/']])('refuses non-http URL %s', async (url) => {
    expect((await callProxy({ url })).status).toBe(400)
  })

  it('forwards a public request with its auth header, without following redirects', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'secret=1' } }))
    const r = await callProxy({ method: 'get', url: 'https://8.8.8.8/v1/things', auth: { type: 'bearer', value: 'sk_test' } })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ status: 200, body: '{\n  "ok": true\n}', headers: { 'content-type': 'application/json' } })
    expect(r.body.headers['set-cookie']).toBeUndefined()
    const [, opts] = fetchSpy.mock.calls[0]
    expect(opts).toMatchObject({ method: 'GET', redirect: 'manual', headers: { Authorization: 'Bearer sk_test' } })
  })

  it('caps the response body at 512 KB', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('x'.repeat(600 * 1024)))
    const r = await callProxy({ url: 'https://8.8.8.8/big' })
    expect(r.body.body).toHaveLength(512 * 1024)
  })
})

describe('one-click unsubscribe', () => {
  beforeEach(resetDb)

  const post = async (t) => {
    const res = await unsubscribe.POST(jsonRequest('/api/unsubscribe', { t }))
    return { status: res.status, body: await res.json() }
  }

  it('GET only redirects to a confirmation page (mail scanners open links)', async () => {
    const user = await makeUser({ alertToken: 'tok_abcdefghijklmnop', dailySummary: true, instantOutages: true })
    const res = await unsubscribe.GET(jsonRequest('/api/unsubscribe?t=tok_abcdefghijklmnop', null, { method: 'GET' }))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/unsubscribe?t=tok_abcdefghijklmnop')
    expect(await db.user.findUnique({ where: { id: user.id } })).toMatchObject({ dailySummary: true, instantOutages: true })
  })

  it('POST turns off all alert emails for that user', async () => {
    const user = await makeUser({ alertToken: 'tok_abcdefghijklmnop', dailySummary: true, instantOutages: true })
    expect(await post('tok_abcdefghijklmnop')).toEqual({ status: 200, body: { ok: true, who: 'user' } })
    expect(await db.user.findUnique({ where: { id: user.id } })).toMatchObject({ dailySummary: false, instantOutages: false })
  })

  it('POST removes every Radar subscription of that address', async () => {
    await db.alertSubscription.createMany({ data: [
      { email: 'r@example.com', alertType: 'breaking', token: 'radar_token_123456' },
      { email: 'r@example.com', alertType: 'deprecation', token: 'radar_token_654321' },
    ] })
    expect((await post('radar_token_123456')).body).toEqual({ ok: true, who: 'radar' })
    expect(await db.alertSubscription.count()).toBe(0)
  })

  it.each([['short'], ['has spaces in the token!!'], [null]])('rejects a malformed token %j', async (t) => {
    expect((await post(t)).status).toBe(400)
  })

  it('an unknown token changes nothing', async () => {
    expect((await post('unknown_token_1234567')).status).toBe(404)
  })
})
