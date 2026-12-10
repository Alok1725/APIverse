import { db } from '@/lib/db'
import { rateLimit, clientKey } from '@/lib/rateLimit'
import { createAuthToken } from '@/lib/authTokens'
import { sendResetEmail } from '@/lib/accountEmails'

/**
 * Sends a password-reset link. Always the same answer, so it doesn't reveal
 * whether the address has an account. Also lets GitHub/Google-only accounts
 * set a password.
 */
export async function POST(request) {
  const limited = await rateLimit(`forgot:${clientKey(request)}`, 10, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many requests. Try again later.' }, { status: 429 })

  const { email } = await request.json().catch(() => ({}))
  const address = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (!address || address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    return Response.json({ error: 'A valid email is required.' }, { status: 400 })
  }

  const user = await db.user.findUnique({ where: { email: address }, select: { id: true } }).catch(() => null)
  if (user) {
    const token = await createAuthToken(user.id, 'reset')
    await sendResetEmail(address, token).catch((e) => console.error('[forgot] email', e.message))
  }
  return Response.json({ ok: true })
}
