import { db } from '@/lib/db'
import { currentUser } from '@/lib/catalog'

const validZone = (tz) => {
  if (typeof tz !== 'string' || tz.length > 64) return false
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false }
}

const shape = (u) => ({ dailySummary: u.dailySummary, instantOutages: u.instantOutages, timezone: u.timezone })

// GET /api/alert-settings → the signed-in user's email preferences
export async function GET() {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ signedIn: false }, { status: 401 })
  return Response.json({ signedIn: true, ...shape(user) })
}

// PATCH /api/alert-settings { dailySummary?, instantOutages?, timezone? }
export async function PATCH(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const data = {}
  if (typeof body.dailySummary === 'boolean') data.dailySummary = body.dailySummary
  if (typeof body.instantOutages === 'boolean') data.instantOutages = body.instantOutages
  if ('timezone' in body) {
    if (!validZone(body.timezone)) return Response.json({ error: 'Unknown timezone' }, { status: 400 })
    data.timezone = body.timezone
  }
  const updated = await db.user.update({ where: { id: user.id }, data })
  return Response.json(shape(updated))
}
