import { describe, it, expect, beforeEach, vi } from 'vitest'
import { resetDb, makeUser, jsonRequest, db } from './helpers.js'
import { verifyPassword } from '../../lib/password.js'

// Emails are captured instead of sent; the link token is what the inbox would get
const sent = []
vi.mock('../../lib/accountEmails.js', () => ({
  sendVerifyEmail: vi.fn(async (to, token) => { sent.push({ kind: 'verify', to, token }) }),
  sendAlreadyRegisteredEmail: vi.fn(async (to, hasPassword) => { sent.push({ kind: 'already', to, hasPassword }) }),
  sendResetEmail: vi.fn(async (to, token) => { sent.push({ kind: 'reset', to, token }) }),
}))
const register = (await import('../../app/api/auth/register/route.js')).POST
const verifyEmail = (await import('../../app/api/auth/verify-email/route.js')).POST
const forgot = (await import('../../app/api/auth/password/forgot/route.js')).POST
const reset = await import('../../app/api/auth/password/reset/route.js')

const lastEmail = (kind) => [...sent].reverse().find((m) => m.kind === kind)
const call = async (handler, url, body, opts) => {
  const res = await handler(jsonRequest(url, body, opts))
  return { status: res.status, body: await res.json() }
}

describe('sign-up and email verification', () => {
  beforeEach(async () => { await resetDb(); sent.length = 0 })

  it('creates an unconfirmed account with no password and emails a link', async () => {
    const r = await call(register, '/api/auth/register', { name: 'Ada', email: ' Ada@Example.com ', password: 'abcd1234' })
    expect(r).toEqual({ status: 200, body: { ok: true, checkEmail: true } })
    const user = await db.user.findUnique({ where: { email: 'ada@example.com' } })
    expect(user).toMatchObject({ name: 'Ada', emailVerified: null, passwordHash: null })
    expect(lastEmail('verify')).toMatchObject({ to: 'ada@example.com' })
  })

  it('the link confirms the address and sets the password chosen at sign-up', async () => {
    await call(register, '/api/auth/register', { email: 'ada@example.com', password: 'abcd1234' })
    const r = await call(verifyEmail, '/api/auth/verify-email', { t: lastEmail('verify').token })
    expect(r).toEqual({ status: 200, body: { ok: true } })
    const user = await db.user.findUnique({ where: { email: 'ada@example.com' } })
    expect(user.emailVerified).toBeInstanceOf(Date)
    expect(await verifyPassword('abcd1234', user.passwordHash)).toBe(true)
  })

  it('the link works only once', async () => {
    await call(register, '/api/auth/register', { email: 'ada@example.com', password: 'abcd1234' })
    const t = lastEmail('verify').token
    await call(verifyEmail, '/api/auth/verify-email', { t })
    expect((await call(verifyEmail, '/api/auth/verify-email', { t })).status).toBe(400)
  })

  it('gives the same answer for an address that already has an account (no account discovery)', async () => {
    await makeUser({ email: 'taken@example.com' })
    const r = await call(register, '/api/auth/register', { email: 'taken@example.com', password: 'another123' })
    expect(r).toEqual({ status: 200, body: { ok: true, checkEmail: true } })
    expect(lastEmail('already')).toMatchObject({ to: 'taken@example.com', hasPassword: true })
    expect(lastEmail('verify')).toBeUndefined()
    // and the existing password is untouched
    const user = await db.user.findUnique({ where: { email: 'taken@example.com' } })
    expect(await verifyPassword('correct horse 42', user.passwordHash)).toBe(true)
  })

  it('a stranger signing up with your address cannot choose your password', async () => {
    await call(register, '/api/auth/register', { email: 'victim@example.com', password: 'stranger1' })
    await call(register, '/api/auth/register', { email: 'victim@example.com', password: 'owner1234' })
    // The owner clicks the link that reached their inbox (the newest)
    await call(verifyEmail, '/api/auth/verify-email', { t: lastEmail('verify').token })
    const user = await db.user.findUnique({ where: { email: 'victim@example.com' } })
    expect(await verifyPassword('owner1234', user.passwordHash)).toBe(true)
    expect(await verifyPassword('stranger1', user.passwordHash)).toBe(false)
  })

  it.each([
    [{ email: 'not-an-email', password: 'abcd1234' }, 'A valid email is required.'],
    [{ email: 'a@example.com', password: 'short1' }, 'Password must be at least 8 characters.'],
    [{ email: 'a@example.com', password: 'lettersonly' }, 'Use a mix of letters and numbers.'],
  ])('rejects bad input %j', async (body, error) => {
    expect(await call(register, '/api/auth/register', body)).toEqual({ status: 400, body: { error } })
  })

  it('limits sign-ups to 10 an hour per IP', async () => {
    const ip = '203.0.113.50'
    for (let i = 0; i < 10; i++) {
      expect((await call(register, '/api/auth/register', { email: `x${i}@example.com`, password: 'abcd1234' }, { ip })).status).toBe(200)
    }
    expect((await call(register, '/api/auth/register', { email: 'x10@example.com', password: 'abcd1234' }, { ip })).status).toBe(429)
  })

  it('resending the link gives the same answer whether or not the address exists', async () => {
    await call(register, '/api/auth/register', { email: 'ada@example.com', password: 'abcd1234' })
    sent.length = 0
    expect(await call(verifyEmail, '/api/auth/verify-email', { email: 'ada@example.com' })).toEqual({ status: 200, body: { ok: true } })
    expect(await call(verifyEmail, '/api/auth/verify-email', { email: 'nobody@example.com' })).toEqual({ status: 200, body: { ok: true } })
    expect(sent.map((m) => m.to)).toEqual(['ada@example.com'])
  })
})

describe('password reset', () => {
  beforeEach(async () => { await resetDb(); sent.length = 0 })

  it('gives the same answer for unknown addresses and only emails real ones', async () => {
    await makeUser({ email: 'ada@example.com' })
    expect(await call(forgot, '/api/auth/password/forgot', { email: 'ada@example.com' })).toEqual({ status: 200, body: { ok: true } })
    expect(await call(forgot, '/api/auth/password/forgot', { email: 'nobody@example.com' })).toEqual({ status: 200, body: { ok: true } })
    expect(sent.map((m) => m.to)).toEqual(['ada@example.com'])
  })

  it('sets the new password, works once, and signs out existing sessions', async () => {
    const user = await makeUser({ email: 'ada@example.com' })
    await call(forgot, '/api/auth/password/forgot', { email: 'ada@example.com' })
    const t = lastEmail('reset').token

    const check = await reset.GET(jsonRequest(`/api/auth/password/reset?t=${t}`, null, { method: 'GET' }))
    expect(await check.json()).toEqual({ valid: true })

    const before = new Date()
    expect(await call(reset.POST, '/api/auth/password/reset', { t, password: 'brandnew99' })).toEqual({ status: 200, body: { ok: true } })
    const after = await db.user.findUnique({ where: { id: user.id } })
    expect(await verifyPassword('brandnew99', after.passwordHash)).toBe(true)
    expect(await verifyPassword('correct horse 42', after.passwordHash)).toBe(false)
    expect(after.sessionsValidAfter.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000)

    expect((await call(reset.POST, '/api/auth/password/reset', { t, password: 'again12345' })).status).toBe(400)
  })

  it('a reset confirms an unconfirmed address and cancels its pending sign-up links', async () => {
    await call(register, '/api/auth/register', { email: 'ada@example.com', password: 'abcd1234' })
    const signupLink = lastEmail('verify').token
    await call(forgot, '/api/auth/password/forgot', { email: 'ada@example.com' })
    await call(reset.POST, '/api/auth/password/reset', { t: lastEmail('reset').token, password: 'brandnew99' })
    const user = await db.user.findUnique({ where: { email: 'ada@example.com' } })
    expect(user.emailVerified).toBeInstanceOf(Date)
    expect((await call(verifyEmail, '/api/auth/verify-email', { t: signupLink })).status).toBe(400)
  })

  it('refuses a weak new password before using up the link', async () => {
    await makeUser({ email: 'ada@example.com' })
    await call(forgot, '/api/auth/password/forgot', { email: 'ada@example.com' })
    const t = lastEmail('reset').token
    expect((await call(reset.POST, '/api/auth/password/reset', { t, password: 'weak' })).status).toBe(400)
    expect((await call(reset.POST, '/api/auth/password/reset', { t, password: 'strong123' })).status).toBe(200)
  })
})
