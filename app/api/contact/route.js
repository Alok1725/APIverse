import { db } from '@/lib/db'
import { rateLimit, clientKey } from '@/lib/rateLimit'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export async function POST(request) {
  const limit = await rateLimit(`contact:${clientKey(request)}`, 5, 3600)
  if (!limit.ok) return Response.json({ error: 'Too many messages. Please try again later.' }, { status: 429 })

  try {
    const body = await request.json().catch(() => ({}))
    const name = String(body.name || '').trim().slice(0, 100)
    const email = String(body.email || '').trim().toLowerCase().slice(0, 200)
    const subject = String(body.subject || 'General').trim().slice(0, 100)
    const message = String(body.message || '').trim().slice(0, 5000)

    if (!name || !email || !message) {
      return Response.json({ error: 'Name, email, and message are required.' }, { status: 400 })
    }
    if (!EMAIL_RE.test(email)) return Response.json({ error: 'Enter a valid email address.' }, { status: 400 })

    const entry = await db.contactMessage.create({ data: { name, email, subject, message } })
    return Response.json({ ok: true, id: entry.id })
  } catch (err) {
    console.error('[/api/contact]', err)
    return Response.json({ error: 'Failed to send message. Please try again.' }, { status: 500 })
  }
}
