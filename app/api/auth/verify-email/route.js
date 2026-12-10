import { db } from '@/lib/db'
import { rateLimit, clientKey } from '@/lib/rateLimit'
import { consumeAuthToken, createAuthToken, pendingSignups } from '@/lib/authTokens'
import { sendVerifyEmail } from '@/lib/accountEmails'

/**
 * POST { t }      confirm the address from the emailed link
 * POST { email }  send a new link (same answer whether or not the address exists)
 */
export async function POST(request) {
  const body = await request.json().catch(() => ({}))

  if (body.t) {
    const used = await consumeAuthToken(body.t, 'verify')
    if (!used) return Response.json({ error: 'This link has expired or was already used. Sign in to get a new one.' }, { status: 400 })
    const pending = used.data || {}
    await db.user.update({
      where: { id: used.userId },
      data: {
        emailVerified: new Date(),
        ...(pending.passwordHash ? { passwordHash: pending.passwordHash } : {}),
        ...(pending.name ? { name: pending.name } : {}),
      },
    })
    return Response.json({ ok: true })
  }

  const limited = await rateLimit(`verify-resend:${clientKey(request)}`, 10, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many requests. Try again later.' }, { status: 429 })
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (email) {
    const user = await db.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } }).catch(() => null)
    // Resend the newest pending sign-up (with its password) as a fresh link
    const [latest] = user && !user.emailVerified ? await pendingSignups(user.id) : []
    if (latest?.data) {
      const token = await createAuthToken(user.id, 'verify', latest.data)
      await sendVerifyEmail(email, token).catch((e) => console.error('[verify-email] resend', e.message))
    }
  }
  return Response.json({ ok: true })
}
