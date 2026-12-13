import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { resetDb, makeUser, db } from './helpers.js'
import { acceptSecondFactor } from '../../lib/mfa.js'
import { newTotpSecret, totpAt, currentStep, newRecoveryCodes } from '../../lib/totp.js'
import { seal } from '../../lib/secretBox.js'

async function setup() {
  const secret = newTotpSecret()
  const { codes, hashes } = newRecoveryCodes()
  const user = await makeUser({ totpSecret: seal(secret), totpEnabledAt: new Date(), recoveryCodes: hashes })
  return { user, secret, codes }
}

describe('acceptSecondFactor (lib/mfa)', () => {
  beforeEach(resetDb)
  const savedSecret = process.env.AUTH_SECRET
  afterEach(() => { process.env.AUTH_SECRET = savedSecret })

  it('accepts the current authenticator code and records its step', async () => {
    const { user, secret } = await setup()
    const step = currentStep()
    expect(await acceptSecondFactor(user.id, totpAt(secret, step))).toBe(true)
    expect((await db.user.findUnique({ where: { id: user.id } })).totpLastStep).toBe(step)
  })

  it('refuses the same code a second time (no replay)', async () => {
    const { user, secret } = await setup()
    const code = totpAt(secret, currentStep())
    expect(await acceptSecondFactor(user.id, code)).toBe(true)
    expect(await acceptSecondFactor(user.id, code)).toBe(false)
  })

  it('lets only one of two simultaneous requests with the same code through', async () => {
    const { user, secret } = await setup()
    const code = totpAt(secret, currentStep())
    const results = await Promise.all([acceptSecondFactor(user.id, code), acceptSecondFactor(user.id, code)])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('crosses off a recovery code when used', async () => {
    const { user, codes } = await setup()
    expect(await acceptSecondFactor(user.id, codes[2].toUpperCase())).toBe(true)
    expect((await db.user.findUnique({ where: { id: user.id } })).recoveryCodes).toHaveLength(7)
    expect(await acceptSecondFactor(user.id, codes[2])).toBe(false)
    expect(await acceptSecondFactor(user.id, codes[3])).toBe(true)
  })

  it('lets only one of two simultaneous requests with the same recovery code through', async () => {
    const { user, codes } = await setup()
    const results = await Promise.all([acceptSecondFactor(user.id, codes[0]), acceptSecondFactor(user.id, codes[0])])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('refuses everything for a user without 2FA, or an unknown user', async () => {
    const user = await makeUser()
    expect(await acceptSecondFactor(user.id, '123456')).toBe(false)
    expect(await acceptSecondFactor('no-such-user', '123456')).toBe(false)
  })

  it.each(['', null, '12345', 'not-a-code', 'aaaaa-bbbbb'])('refuses %j', async (code) => {
    const { user } = await setup()
    expect(await acceptSecondFactor(user.id, code)).toBe(false)
  })

  it('refuses codes once the auth secret has changed (stored secret unreadable)', async () => {
    const { user, secret } = await setup()
    process.env.AUTH_SECRET = 'rotated-secret'
    expect(await acceptSecondFactor(user.id, totpAt(secret, currentStep()))).toBe(false)
  })
})
