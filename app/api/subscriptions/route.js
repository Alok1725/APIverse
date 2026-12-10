import { db } from '@/lib/db'
import { isPublicUrl } from '@/lib/netguard'
import { currentUser, findApi, toCard, CARD_SELECT } from '@/lib/catalog'

const ALERT_TYPES = ['downtime', 'breaking_change']
const CHANNELS = ['email', 'webhook']

/** Empty, or a public https URL (resolved, so names pointing at internal addresses are refused). */
async function validWebhook(url) {
  if (!url) return true
  return isPublicUrl(String(url).trim(), { httpsOnly: true })
}

const shape = (s) => ({
  apiSlug: s.api?.slug,
  api: s.api ? toCard(s.api) : undefined,
  alertOn: s.alertOn,
  channels: s.channels,
  webhook: s.webhook,
  isActive: s.isActive,
})

// GET /api/subscriptions?apiSlug=stripe → one subscription; without apiSlug → all of the user's
export async function GET(request) {
  const user = await currentUser().catch(() => null)
  const apiSlug = new URL(request.url).searchParams.get('apiSlug')
  if (!user) return Response.json({ signedIn: false, subscribed: false, subscriptions: [] })

  if (apiSlug) {
    const api = await findApi(apiSlug, { select: { id: true } })
    const sub = api && await db.subscription.findUnique({ where: { userId_apiId: { userId: user.id, apiId: api.id } } })
    return Response.json({ signedIn: true, subscribed: !!sub?.isActive, subscription: sub ? shape(sub) : null })
  }

  const subs = await db.subscription.findMany({
    where: { userId: user.id, isActive: true },
    orderBy: { createdAt: 'desc' },
    include: { api: { select: CARD_SELECT } },
  })
  return Response.json({ signedIn: true, subscriptions: subs.map(shape) })
}

// POST /api/subscriptions { apiSlug }: toggle on/off
export async function POST(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in to get alerts' }, { status: 401 })

  const { apiSlug, timezone } = await request.json().catch(() => ({}))
  // The morning summary goes out at 9:00 in this timezone
  if (timezone && !user.timezone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: timezone })
      await db.user.update({ where: { id: user.id }, data: { timezone: String(timezone).slice(0, 64) } })
    } catch { /* unknown zone: keep default */ }
  }
  const api = apiSlug ? await findApi(apiSlug, { select: { id: true } }) : null
  if (!api) return Response.json({ error: 'API not found' }, { status: 404 })

  const key = { userId_apiId: { userId: user.id, apiId: api.id } }
  const existing = await db.subscription.findUnique({ where: key })
  if (existing) {
    const updated = await db.subscription.update({ where: key, data: { isActive: !existing.isActive } })
    return Response.json({ subscribed: updated.isActive })
  }
  await db.subscription.create({
    data: { userId: user.id, apiId: api.id, alertOn: ALERT_TYPES, channels: ['email'], isActive: true },
  })
  return Response.json({ subscribed: true })
}

// PATCH /api/subscriptions { apiSlug, alertOn?, channels?, webhook? }: configure alerts
export async function PATCH(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in required' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const api = body.apiSlug ? await findApi(body.apiSlug, { select: { id: true } }) : null
  if (!api) return Response.json({ error: 'API not found' }, { status: 404 })
  if (!(await validWebhook(body.webhook))) return Response.json({ error: 'Webhook must be a public https:// URL' }, { status: 400 })

  const data = {}
  if (Array.isArray(body.alertOn)) data.alertOn = body.alertOn.filter((a) => ALERT_TYPES.includes(a))
  if (Array.isArray(body.channels)) data.channels = body.channels.filter((c) => CHANNELS.includes(c))
  if ('webhook' in body) data.webhook = body.webhook?.trim() || null

  const sub = await db.subscription.upsert({
    where: { userId_apiId: { userId: user.id, apiId: api.id } },
    update: data,
    create: { userId: user.id, apiId: api.id, alertOn: data.alertOn ?? ALERT_TYPES, channels: data.channels ?? ['email'], webhook: data.webhook ?? null },
    include: { api: { select: CARD_SELECT } },
  })
  return Response.json({ subscription: shape(sub) })
}
