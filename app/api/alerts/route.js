import { db } from '@/lib/db'
import { randomBytes } from 'node:crypto'
import { rateLimit, clientKey } from '@/lib/rateLimit'

export async function POST(request) {
  const limited = await rateLimit(`alerts:${clientKey(request)}`, 10, 3600)
  if (!limited.ok) return Response.json({ error: 'Too many requests. Try again later.' }, { status: 429 })

  let body
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { email, alertType } = body
  let timezone = null
  try { if (body.timezone) { new Intl.DateTimeFormat('en', { timeZone: body.timezone }); timezone = String(body.timezone).slice(0, 64) } } catch { /* ignore unknown zones */ }

  if (!email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return Response.json({ error: 'Valid email is required' }, { status: 400 })
  }

  const type = alertType || 'all'
  if (!['all', 'breaking', 'deprecation'].includes(type)) {
    return Response.json({ error: 'Invalid alert type' }, { status: 400 })
  }

  try {
    const sub = await db.alertSubscription.upsert({
      where: { email_alertType: { email: email.trim().toLowerCase(), alertType: type } },
      update: timezone ? { timezone } : {},
      // token: one-click unsubscribe link in every email
      create: { email: email.trim().toLowerCase(), alertType: type, timezone, token: randomBytes(18).toString('base64url') },
    })
    return Response.json({ ok: true, id: sub.id, emailDelivery: !!((process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) || process.env.RESEND_API_KEY) })
  } catch (err) {
    console.error('[/api/alerts]', err)
    return Response.json({ error: 'Failed to save subscription' }, { status: 500 })
  }
}
