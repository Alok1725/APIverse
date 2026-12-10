import { db } from '@/lib/db'

/**
 * Double opt-in confirmation for Radar emails. POST only (from the
 * confirmation page's button): mail scanners open links, and a GET that
 * confirmed would subscribe addresses without their owner.
 */
export async function POST(request) {
  const { t } = await request.json().catch(() => ({}))
  if (typeof t !== 'string' || !/^[\w-]{20,40}$/.test(t)) return Response.json({ error: 'Invalid link' }, { status: 400 })
  const sub = await db.alertSubscription.findUnique({ where: { token: t }, select: { id: true, email: true, confirmedAt: true } }).catch(() => null)
  if (!sub) return Response.json({ error: 'This link has expired or the subscription was removed' }, { status: 404 })
  if (!sub.confirmedAt) await db.alertSubscription.update({ where: { id: sub.id }, data: { confirmedAt: new Date() } })
  return Response.json({ ok: true })
}
