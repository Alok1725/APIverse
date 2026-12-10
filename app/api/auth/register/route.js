import { db } from '@/lib/db'
import { hashPassword, passwordProblem } from '@/lib/password'
import { rateLimit, clientKey } from '@/lib/rateLimit'
import { createAuthToken } from '@/lib/authTokens'
import { sendVerifyEmail, sendAlreadyRegisteredEmail } from '@/lib/accountEmails'

/**
 * Sign-up. The answer is the same whether or not the address already has an
 * account ("check your inbox"), so the form can't be used to find out who is
 * registered; the inbox gets either a confirmation link or a note that an
 * account exists. Password sign-in works once the address is confirmed.
 */
export async function POST(request) {
  const limited = await rateLimit(`register:${clientKey(request)}`, 10, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many sign-up attempts. Try again later.' }, { status: 429 })

  let body
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid request' }, { status: 400 })
  }

  const { name, email, password } = body
  if (typeof email !== 'string' || !email.trim() || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return Response.json({ error: 'A valid email is required.' }, { status: 400 })
  }
  const problem = passwordProblem(password)
  if (problem) return Response.json({ error: problem }, { status: 400 })

  const normalizedEmail = email.trim().toLowerCase()
  const done = Response.json({ ok: true, checkEmail: true })

  try {
    const existing = await db.user.findUnique({ where: { email: normalizedEmail }, select: { id: true, emailVerified: true, passwordHash: true } })
    if (existing?.emailVerified) {
      await sendAlreadyRegisteredEmail(normalizedEmail, !!existing.passwordHash).catch((e) => console.error('[register] email', e.message))
      return done
    }

    // New, or registered but never confirmed. The account itself holds no
    // password until confirmed: this link carries the one chosen here, so only
    // the inbox owner decides which password the account gets.
    const displayName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : normalizedEmail.split('@')[0]
    const user = existing || await db.user.create({ data: { email: normalizedEmail, name: displayName }, select: { id: true } })
    const token = await createAuthToken(user.id, 'verify', { passwordHash: await hashPassword(password), name: displayName })
    await sendVerifyEmail(normalizedEmail, token).catch((e) => console.error('[register] email', e.message))
    return done
  } catch (err) {
    console.error('[register]', err.message)
    return Response.json({ error: 'Could not create account. Please try again.' }, { status: 500 })
  }
}
