import { db } from '@/lib/db'
import { hashPassword, passwordProblem } from '@/lib/password'
import { rateLimit, clientKey } from '@/lib/rateLimit'

export async function POST(request) {
  const limited = await rateLimit(`register:${clientKey(request)}`, 10, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many sign-up attempts. Try again later.' }, { status: 429 })

  let body
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid request' }, { status: 400 })
  }

  const { name, email, password } = body
  if (!email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return Response.json({ error: 'A valid email is required.' }, { status: 400 })
  }
  const problem = passwordProblem(password)
  if (problem) return Response.json({ error: problem }, { status: 400 })

  const normalizedEmail = email.trim().toLowerCase()

  try {
    const existing = await db.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } })
    if (existing) {
      return Response.json({ error: 'An account with this email already exists. Sign in instead.' }, { status: 409 })
    }

    const user = await db.user.create({
      data: {
        email: normalizedEmail,
        name: name?.trim().slice(0, 80) || normalizedEmail.split('@')[0],
        passwordHash: await hashPassword(password),
      },
      select: { id: true },
    })

    return Response.json({ ok: true, id: user.id })
  } catch {
    return Response.json({ error: 'Could not create account. Please try again.' }, { status: 500 })
  }
}
