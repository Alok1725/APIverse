import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { resetDb, makeUser, db } from './helpers.js'
import { createAuthToken, consumeAuthToken, peekAuthToken, pendingSignups } from '../../lib/authTokens.js'

const sha256 = (t) => createHash('sha256').update(t).digest('hex')

describe('one-time email links (lib/authTokens)', () => {
  beforeEach(resetDb)
  afterEach(() => vi.useRealTimers())

  it('stores only the SHA-256 of the token, never the token itself', async () => {
    const user = await makeUser()
    const token = await createAuthToken(user.id, 'reset')
    const [row] = await db.authToken.findMany()
    expect(row.tokenHash).toBe(sha256(token))
    expect(JSON.stringify(row)).not.toContain(token)
  })

  it('works exactly once', async () => {
    const user = await makeUser()
    const token = await createAuthToken(user.id, 'reset')
    expect(await consumeAuthToken(token, 'reset')).toEqual({ userId: user.id, data: null })
    expect(await consumeAuthToken(token, 'reset')).toBeNull()
  })

  it('stops working after it expires (reset: 1 hour)', async () => {
    const user = await makeUser()
    const token = await createAuthToken(user.id, 'reset')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 3600 * 1000 + 1000)
    expect(await peekAuthToken(token, 'reset')).toBe(false)
    expect(await consumeAuthToken(token, 'reset')).toBeNull()
  })

  it('a reset link cannot be used as a verify link, or the other way round', async () => {
    const user = await makeUser()
    const token = await createAuthToken(user.id, 'reset')
    expect(await consumeAuthToken(token, 'verify')).toBeNull()
    expect(await peekAuthToken(token, 'verify')).toBe(false)
  })

  it('a new reset link replaces the previous one', async () => {
    const user = await makeUser()
    const first = await createAuthToken(user.id, 'reset')
    const second = await createAuthToken(user.id, 'reset')
    expect(await peekAuthToken(first, 'reset')).toBe(false)
    expect(await peekAuthToken(second, 'reset')).toBe(true)
  })

  it('keeps the three newest sign-up links, each with its own data', async () => {
    const user = await makeUser({ verified: false, password: null })
    const tokens = []
    for (let i = 1; i <= 4; i++) tokens.push(await createAuthToken(user.id, 'verify', { name: `try ${i}` }))
    expect(await peekAuthToken(tokens[0], 'verify')).toBe(false)
    for (const t of tokens.slice(1)) expect(await peekAuthToken(t, 'verify')).toBe(true)
    expect((await pendingSignups(user.id)).map((p) => p.data.name)).toEqual(['try 4', 'try 3', 'try 2'])
  })

  it('using one sign-up link cancels the others', async () => {
    const user = await makeUser({ verified: false, password: null })
    const a = await createAuthToken(user.id, 'verify', { name: 'a' })
    const b = await createAuthToken(user.id, 'verify', { name: 'b' })
    expect((await consumeAuthToken(a, 'verify')).data).toEqual({ name: 'a' })
    expect(await consumeAuthToken(b, 'verify')).toBeNull()
  })

  it.each([undefined, null, '', 'short', 'x'.repeat(80), 'has spaces in it that are not allowed in a token!!'])(
    'rejects a malformed token %j without a database lookup', async (bad) => {
      const spy = vi.spyOn(db.authToken, 'findUnique')
      expect(await consumeAuthToken(bad, 'reset')).toBeNull()
      expect(await peekAuthToken(bad, 'reset')).toBe(false)
      expect(spy).not.toHaveBeenCalled()
      spy.mockRestore()
    })
})
