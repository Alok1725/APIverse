import { describe, it, expect, beforeEach, vi } from 'vitest'
import { resetDb, makeUser, jsonRequest, db } from './helpers.js'

// The proxy asks auth() who is signed in; tests decide
const session = vi.hoisted(() => ({ current: null }))
vi.mock('../../auth.js', () => ({ auth: async () => session.current }))
// DNS answers are scripted, and the outgoing request is recorded instead of sent:
// these tests never touch the network
const net = vi.hoisted(() => ({ answers: [], response: null }))
vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => {
    const next = net.answers.length > 1 ? net.answers.shift() : net.answers[0]
    if (!next) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' })
    return next
  }),
}))
vi.mock('../../lib/netguard.js', async (importOriginal) => ({
  ...(await importOriginal()),
  requestPinned: vi.fn(async () => net.response),
}))
const { lookup } = await import('node:dns/promises')
const { requestPinned } = await import('../../lib/netguard.js')
const proxy = (await import('../../app/api/proxy/route.js')).POST
const unsubscribe = await import('../../app/api/unsubscribe/route.js')

const callProxy = async (body) => {
  const res = await proxy(jsonRequest('/api/proxy', body))
  return { status: res.status, body: await res.json() }
}
const reply = (body, { status = 200, headers = {} } = {}) => {
  const buf = Buffer.from(body)
  return { status, statusText: 'OK', headers, body: buf.subarray(0, 512 * 1024), totalBytes: buf.length, truncated: buf.length > 512 * 1024 }
}

describe('playground proxy', () => {
  beforeEach(() => {
    session.current = { user: { id: 'u1', email: `p${Math.random()}@example.com` } }
    net.answers = [[{ address: '93.184.216.34', family: 4 }]]
    net.response = reply('{}')
    requestPinned.mockClear()
    lookup.mockClear()
  })

  it('needs a signed-in user', async () => {
    session.current = null
    expect((await callProxy({ url: 'https://api.example.com/' })).status).toBe(401)
  })

  it('a session waiting for its 2FA code counts as signed out', async () => {
    session.current = { mfaPending: true, user: null }
    expect((await callProxy({ url: 'https://api.example.com/' })).status).toBe(401)
  })

  it.each([
    'http://127.0.0.1:3000/api/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/',
    'http://[::1]/',
    'http://localhost:4100/',
    'http://[64:ff9b::7f00:1]/',
  ])('refuses the internal address %s without sending anything', async (url) => {
    expect(await callProxy({ url })).toEqual({ status: 403, body: { error: 'Requests to private or internal addresses are not allowed' } })
    expect(requestPinned).not.toHaveBeenCalled()
  })

  it('refuses a name that resolves inward', async () => {
    net.answers = [[{ address: '10.1.2.3', family: 4 }]]
    expect((await callProxy({ url: 'https://inward.example.com/' })).status).toBe(403)
    expect(requestPinned).not.toHaveBeenCalled()
  })

  it('DNS rebinding: connects to the address it checked, never looking the name up again', async () => {
    // first answer public (passes the check), every later answer private
    net.answers = [[{ address: '93.184.216.34', family: 4 }], [{ address: '127.0.0.1', family: 4 }]]
    expect((await callProxy({ url: 'https://rebind.example.com/data' })).status).toBe(200)
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(requestPinned).toHaveBeenCalledWith('https://rebind.example.com/data', { address: '93.184.216.34', family: 4 }, expect.anything())
  })

  it.each([['file:///etc/passwd'], ['ftp://8.8.8.8/']])('refuses non-http URL %s', async (url) => {
    expect((await callProxy({ url })).status).toBe(400)
  })

  it('forwards the request with its auth header and returns a safe subset of headers', async () => {
    net.response = reply('{"ok":true}', { headers: { 'content-type': 'application/json', 'set-cookie': ['secret=1'], location: '/next' } })
    const r = await callProxy({ method: 'post', url: 'https://api.example.com/v1/things', auth: { type: 'bearer', value: 'sk_test' }, body: { a: 1 } })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ status: 200, body: '{\n  "ok": true\n}', headers: { 'content-type': 'application/json', location: '/next' } })
    expect(r.body.headers['set-cookie']).toBeUndefined()
    const [, , opts] = requestPinned.mock.calls[0]
    expect(opts).toMatchObject({ method: 'POST', body: '{"a":1}', headers: { Authorization: 'Bearer sk_test', 'Content-Type': 'application/json' }, maxBytes: 512 * 1024 })
  })

  it('reports the full size but returns at most 512 KB', async () => {
    net.response = reply('x'.repeat(600 * 1024))
    const r = await callProxy({ url: 'https://api.example.com/big' })
    expect(r.body.body).toHaveLength(512 * 1024)
    expect(r.body.size).toBe('600.0 KB')
  })

  it('reports a timeout as 408', async () => {
    requestPinned.mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'AbortError' }))
    expect((await callProxy({ url: 'https://api.example.com/slow' })).body).toMatchObject({ status: 408 })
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
