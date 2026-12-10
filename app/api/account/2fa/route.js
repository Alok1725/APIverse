import QRCode from 'qrcode'
import { auth } from '@/auth'
import { db } from '@/lib/db'
import { rateLimit } from '@/lib/rateLimit'
import { newTotpSecret, verifyTotp, otpauthUrl, newRecoveryCodes, currentStep } from '@/lib/totp'
import { seal, open } from '@/lib/secretBox'
import { acceptSecondFactor } from '@/lib/mfa'

async function signedInUser() {
  const session = await auth()
  if (!session?.user?.id) return null
  return db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, totpSecret: true, totpEnabledAt: true, recoveryCodes: true },
  })
}

/** GET: whether 2FA is on, and how many recovery codes are left */
export async function GET() {
  const user = await signedInUser()
  if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 })
  return Response.json({ enabled: !!user.totpEnabledAt, recoveryCodesLeft: user.recoveryCodes.length })
}

/**
 * POST { action }
 *  setup              new secret: QR code and text key for the authenticator app (not on yet)
 *  enable { code }    first code from the app turns 2FA on; returns 8 recovery codes, shown once
 *  disable { code }   needs a current code (or recovery code), so an unlocked laptop isn't enough
 *  recovery { code }  new recovery codes (the old ones stop working)
 */
export async function POST(request) {
  const user = await signedInUser()
  if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 })
  const limited = await rateLimit(`mfa-manage:${user.id}`, 10, 900)
  if (!limited.ok) return Response.json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, { status: 429 })

  const { action, code } = await request.json().catch(() => ({}))
  const enabled = !!user.totpEnabledAt

  if (action === 'setup') {
    if (enabled) return Response.json({ error: 'Two-factor sign-in is already on.' }, { status: 400 })
    const secret = newTotpSecret()
    await db.user.update({ where: { id: user.id }, data: { totpSecret: seal(secret), totpLastStep: null } })
    const url = otpauthUrl(secret, user.email)
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 220 })
    return Response.json({ qr, secret: secret.match(/.{1,4}/g).join(' '), url })
  }

  if (action === 'enable') {
    if (enabled) return Response.json({ error: 'Two-factor sign-in is already on.' }, { status: 400 })
    const secret = open(user.totpSecret)
    if (!secret) return Response.json({ error: 'Start the setup again.' }, { status: 400 })
    const step = verifyTotp(secret, code)
    if (step == null) return Response.json({ error: 'That code didn’t match. Check the time on your phone and try the newest code.' }, { status: 400 })
    const { codes, hashes } = newRecoveryCodes()
    await db.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpLastStep: Math.max(step, currentStep() - 1), recoveryCodes: hashes } })
    return Response.json({ ok: true, recoveryCodes: codes })
  }

  if (action === 'disable' || action === 'recovery') {
    if (!enabled) return Response.json({ error: 'Two-factor sign-in is off.' }, { status: 400 })
    if (!(await acceptSecondFactor(user.id, code))) return Response.json({ error: 'That code didn’t match.' }, { status: 400 })
    if (action === 'disable') {
      await db.user.update({ where: { id: user.id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] } })
      return Response.json({ ok: true })
    }
    const { codes, hashes } = newRecoveryCodes()
    await db.user.update({ where: { id: user.id }, data: { recoveryCodes: hashes } })
    return Response.json({ ok: true, recoveryCodes: codes })
  }

  return Response.json({ error: 'Unknown action' }, { status: 400 })
}
