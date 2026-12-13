import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { resetDb, makeUser, db } from './helpers.js'
import { newTotpSecret, totpAt, currentStep, newRecoveryCodes } from '../../lib/totp.js'
import { seal } from '../../lib/secretBox.js'
import { hashPassword } from '../../lib/password.js'
import { createAuthToken } from '../../lib/authTokens.js'

// auth.js hands its config to NextAuth; capture it so the real callbacks can be called directly
const captured = vi.hoisted(() => ({}))
vi.mock('next-auth', () => ({
  default: (config) => { captured.config = config; return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() } },
  CredentialsSignin: class CredentialsSignin extends Error {},
}))
vi.mock('next-auth/providers/credentials', () => ({ default: (opts) => ({ id: 'credentials', ...opts }) }))
vi.mock('next-auth/providers/github', () => ({ default: (opts) => ({ id: 'github', ...opts }) }))
vi.mock('next-auth/providers/google', () => ({ default: (opts) => ({ id: 'google', ...opts }) }))
await import('../../auth.js')
const { providers, callbacks } = captured.config
const authorize = (email, password) => providers[0].authorize({ email, password }, new Request('https://apiverse.test/api/auth/callback/credentials', { headers: { 'cf-connecting-ip': '192.0.2.10' } }))
const errorCode = (p) => p.then(() => 'no error', (e) => e.code)

/** A verified user with 2FA on; returns the user and the plain TOTP secret. */
async function userWith2fa(over = {}) {
  const secret = newTotpSecret()
  const { codes, hashes } = newRecoveryCodes()
  const user = await makeUser({ totpSecret: seal(secret), totpEnabledAt: new Date(), recoveryCodes: hashes, ...over })
  return { user, secret, codes }
}
const nowCode = (secret) => totpAt(secret, currentStep())

/** Signs in through the jwt callback the way NextAuth does, then returns the token. */
const signInToken = (user) => callbacks.jwt({ token: {}, user: { id: user.id, email: user.email, name: user.name }, account: { provider: 'credentials' } })
const sessionOf = (token) => callbacks.session({ session: { user: { name: 'x', email: 'x' }, expires: '2030-01-01T00:00:00.000Z' }, token })

describe('password sign-in (Credentials authorize)', () => {
  beforeEach(resetDb)

  it('accepts the right password, matching the email in any case', async () => {
    const user = await makeUser({ email: 'ada@example.com' })
    expect(await authorize(' ADA@example.com ', 'correct horse 42')).toEqual({ id: user.id, name: user.name, email: 'ada@example.com', image: null })
  })

  it('refuses a wrong password or an unknown email the same way', async () => {
    await makeUser({ email: 'ada@example.com' })
    expect(await authorize('ada@example.com', 'wrong password 1')).toBeNull()
    expect(await authorize('nobody@example.com', 'correct horse 42')).toBeNull()
  })

  it('refuses a password for a GitHub/Google-only account', async () => {
    await makeUser({ email: 'oauth@example.com', password: null })
    expect(await authorize('oauth@example.com', 'anything123')).toBeNull()
  })

  it('says "confirm your email" only to someone who knows the pending password', async () => {
    const user = await makeUser({ email: 'new@example.com', verified: false, password: null })
    await createAuthToken(user.id, 'verify', { passwordHash: await hashPassword('pending123'), name: 'New' })
    expect(await errorCode(authorize('new@example.com', 'pending123'))).toBe('unverified')
    expect(await authorize('new@example.com', 'guess12345')).toBeNull()
  })

  it('locks an account after 10 tries in 15 minutes, even with the right password', async () => {
    await makeUser({ email: 'target@example.com' })
    for (let i = 0; i < 10; i++) await authorize('target@example.com', `guess${i}abc`)
    expect(await errorCode(authorize('target@example.com', 'correct horse 42'))).toBe('rate_limited')
  })
})

describe('two-factor sign-in (jwt and session callbacks)', () => {
  beforeEach(resetDb)

  it('without 2FA, signing in gives a full session', async () => {
    const user = await makeUser()
    const token = await signInToken(user)
    expect(token).toMatchObject({ id: user.id, mfaPending: false })
    expect((await sessionOf(token)).user.id).toBe(user.id)
  })

  it('with 2FA, the session has no user until the code is entered (regression: user must be null)', async () => {
    const { user } = await userWith2fa()
    const token = await signInToken(user)
    expect(token.mfaPending).toBe(true)
    expect(await sessionOf(token)).toEqual({ expires: '2030-01-01T00:00:00.000Z', mfaPending: true, user: null })
  })

  it('the right code completes sign-in; a wrong one does not', async () => {
    const { user, secret } = await userWith2fa()
    let token = await signInToken(user)
    token = await callbacks.jwt({ token, trigger: 'update', session: { mfaCode: '000000' } })
    expect(token.mfaPending).toBe(true)
    token = await callbacks.jwt({ token, trigger: 'update', session: { mfaCode: nowCode(secret) } })
    expect(token.mfaPending).toBe(false)
    expect((await sessionOf(token)).user.id).toBe(user.id)
  })

  it('a recovery code also completes sign-in, once', async () => {
    const { user, codes } = await userWith2fa()
    const t1 = await callbacks.jwt({ token: await signInToken(user), trigger: 'update', session: { mfaCode: codes[0] } })
    expect(t1.mfaPending).toBe(false)
    const t2 = await callbacks.jwt({ token: await signInToken(user), trigger: 'update', session: { mfaCode: codes[0] } })
    expect(t2.mfaPending).toBe(true)
  })

  it('allows 10 code attempts per 15 minutes, then refuses even the right code', async () => {
    const { user, secret } = await userWith2fa()
    let token = await signInToken(user)
    for (let i = 0; i < 10; i++) token = await callbacks.jwt({ token, trigger: 'update', session: { mfaCode: '000000' } })
    token = await callbacks.jwt({ token, trigger: 'update', session: { mfaCode: nowCode(secret) } })
    expect(token.mfaPending).toBe(true)
  })
})

describe('sessions are re-checked against the account', () => {
  beforeEach(resetDb)
  afterEach(() => vi.useRealTimers())

  it('a password reset signs out sessions started before it', async () => {
    const user = await makeUser()
    const token = await signInToken(user)
    await db.user.update({ where: { id: user.id }, data: { sessionsValidAfter: new Date(Date.now() + 1000) } })
    expect(await callbacks.jwt({ token: { ...token, checkedAt: 0 } })).toBeNull()
  })

  it('a session started after the reset stays signed in', async () => {
    const user = await makeUser({ sessionsValidAfter: new Date(Date.now() - 60_000) })
    const token = await signInToken(user)
    expect(await callbacks.jwt({ token: { ...token, checkedAt: 0 } })).toMatchObject({ id: user.id })
  })

  it('a deleted account is signed out', async () => {
    const user = await makeUser()
    const token = await signInToken(user)
    await db.user.delete({ where: { id: user.id } })
    expect(await callbacks.jwt({ token: { ...token, checkedAt: 0 } })).toBeNull()
  })

  it('re-reads the account at most every 5 minutes', async () => {
    const user = await makeUser()
    const token = await signInToken(user)
    const spy = vi.spyOn(db.user, 'findUnique')
    await callbacks.jwt({ token })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('GitHub and Google sign-in', () => {
  beforeEach(resetDb)
  afterEach(() => vi.restoreAllMocks())

  it('Google: only with a verified email', async () => {
    const account = { provider: 'google' }
    expect(await callbacks.signIn({ account, profile: { email_verified: true }, user: { email: 'a@example.com' } })).toBe(true)
    expect(await callbacks.signIn({ account, profile: { email_verified: false }, user: { email: 'a@example.com' } })).toBe('/signin?error=OAuthEmailUnverified')
  })

  it('GitHub: only if the address is verified on the GitHub account', async () => {
    const account = { provider: 'github', access_token: 'gho_test' }
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    fetchSpy.mockResolvedValueOnce(Response.json([{ email: 'A@example.com', verified: true }]))
    expect(await callbacks.signIn({ account, user: { email: 'a@example.com' } })).toBe(true)
    fetchSpy.mockResolvedValueOnce(Response.json([{ email: 'a@example.com', verified: false }]))
    expect(await callbacks.signIn({ account, user: { email: 'a@example.com' } })).toBe('/signin?error=OAuthEmailUnverified')
    fetchSpy.mockRejectedValueOnce(new Error('network'))
    expect(await callbacks.signIn({ account, user: { email: 'a@example.com' } })).toBe('/signin?error=OAuthEmailUnverified')
  })

  it('first OAuth sign-in creates a verified account', async () => {
    const token = await callbacks.jwt({ token: {}, user: { id: 'gh-123', email: 'New@Example.com', name: 'New Person' }, account: { provider: 'github' } })
    const user = await db.user.findUnique({ where: { email: 'new@example.com' } })
    expect(user.emailVerified).toBeInstanceOf(Date)
    expect(token.id).toBe(user.id)
  })

  it('takes over an unconfirmed account made by someone else: their password and sessions are dropped', async () => {
    const squatter = await makeUser({ email: 'owner@example.com', verified: false, password: 'squatter1' })
    await callbacks.jwt({ token: {}, user: { id: 'g-1', email: 'owner@example.com', name: 'Owner' }, account: { provider: 'google' } })
    const after = await db.user.findUnique({ where: { id: squatter.id } })
    expect(after.passwordHash).toBeNull()
    expect(after.emailVerified).toBeInstanceOf(Date)
    expect(after.sessionsValidAfter).toBeInstanceOf(Date)
  })

  it('a verified account keeps its password when its owner adds Google', async () => {
    const user = await makeUser({ email: 'owner@example.com' })
    await callbacks.jwt({ token: {}, user: { id: 'g-1', email: 'owner@example.com', name: 'Owner' }, account: { provider: 'google' } })
    expect((await db.user.findUnique({ where: { id: user.id } })).passwordHash).toBe(user.passwordHash)
  })
})
