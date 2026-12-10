/**
 * Second sign-in factor, shared by sign-in (auth.js) and the 2FA settings.
 */
import { db } from './db'
import { verifyTotp, matchRecoveryCode } from './totp'
import { open } from './secretBox'

/**
 * Accepts a 6-digit authenticator code or an unused recovery code for a user
 * with 2FA set up, and records its use: a code can't be used twice (also when
 * two requests race), a recovery code is crossed off.
 */
export async function acceptSecondFactor(userId, code) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpLastStep: true, recoveryCodes: true } })
  if (!user?.totpSecret) return false
  const raw = String(code || '').trim()
  if (/^\d{6}$/.test(raw.replace(/\s/g, ''))) {
    const secret = open(user.totpSecret)
    const step = secret ? verifyTotp(secret, raw, user.totpLastStep) : null
    if (step == null) return false
    const r = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } })
    return r.count === 1
  }
  const i = matchRecoveryCode(raw, user.recoveryCodes)
  if (i < 0) return false
  // Conditional on the list being unchanged, so one recovery code can't be used twice at once
  const r = await db.user.updateMany({ where: { id: userId, recoveryCodes: { equals: user.recoveryCodes } }, data: { recoveryCodes: user.recoveryCodes.filter((_, j) => j !== i) } })
  return r.count === 1
}
