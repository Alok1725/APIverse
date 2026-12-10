import { db } from '@/lib/db'
import { hashPassword, passwordProblem } from '@/lib/password'
import { rateLimit, clientKey } from '@/lib/rateLimit'
import { consumeAuthToken, peekAuthToken } from '@/lib/authTokens'

/** GET ?t=  whether the link still works (to show the form or an "expired" note) */
export async function GET(request) {
  const t = new URL(request.url).searchParams.get('t') || ''
  return Response.json({ valid: await peekAuthToken(t, 'reset') })
}

/**
 * POST { t, password }  set the new password. The link works once; the
 * address counts as confirmed (the link reached its inbox), and every
 * existing session is signed out. Two-factor sign-in, if on, stays on.
 */
export async function POST(request) {
  const limited = await rateLimit(`reset:${clientKey(request)}`, 20, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many requests. Try again later.' }, { status: 429 })

  const { t, password } = await request.json().catch(() => ({}))
  const problem = passwordProblem(password)
  if (problem) return Response.json({ error: problem }, { status: 400 })

  const userId = (await consumeAuthToken(t, 'reset'))?.userId
  if (!userId) return Response.json({ error: 'This link has expired or was already used. Ask for a new one.' }, { status: 400 })

  const user = await db.user.findUnique({ where: { id: userId }, select: { emailVerified: true } })
  await db.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(password),
      sessionsValidAfter: new Date(),
      ...(user?.emailVerified ? {} : { emailVerified: new Date() }),
    },
  })
  await db.authToken.deleteMany({ where: { userId, type: 'verify' } })
  return Response.json({ ok: true })
}
