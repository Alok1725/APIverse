import { db } from '@/lib/db'

const valid = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(t)

/** Stops alert emails for the person this token belongs to. */
async function unsubscribe(token) {
  const user = await db.user.findUnique({ where: { alertToken: token }, select: { id: true } })
  if (user) {
    await db.user.update({ where: { id: user.id }, data: { dailySummary: false, instantOutages: false } })
    return 'user'
  }
  const sub = await db.alertSubscription.findUnique({ where: { token }, select: { email: true } })
  if (sub) {
    await db.alertSubscription.deleteMany({ where: { email: sub.email } })
    return 'radar'
  }
  return null
}

// Links in emails land on a confirmation page: mail scanners open links, so GET changes nothing
export async function GET(request) {
  const t = new URL(request.url).searchParams.get('t') || ''
  // Relative Location: behind Render's proxy request.url is the internal localhost:10000 address
  return new Response(null, { status: 303, headers: { Location: `/unsubscribe?t=${encodeURIComponent(t)}` } })
}

// POST from the confirmation page ({ t }) or a mail app's one-click button (?t=…, RFC 8058)
export async function POST(request) {
  const url = new URL(request.url)
  let t = url.searchParams.get('t')
  if (!t) t = (await request.json().catch(() => ({}))).t
  if (!valid(t)) return Response.json({ error: 'Invalid link' }, { status: 400 })
  const who = await unsubscribe(t).catch(() => null)
  if (!who) return Response.json({ error: 'This link has expired or was already used' }, { status: 404 })
  return Response.json({ ok: true, who })
}
