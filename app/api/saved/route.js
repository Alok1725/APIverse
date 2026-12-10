import { db } from '@/lib/db'
import { currentUser, findApi, toCard, CARD_SELECT } from '@/lib/catalog'

// GET /api/saved: the signed-in user's saved APIs
export async function GET() {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ saved: [], signedIn: false })

  const rows = await db.savedApi.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    include: { api: { select: CARD_SELECT } },
  })
  return Response.json({ signedIn: true, saved: rows.map((r) => ({ ...toCard(r.api), savedAt: r.createdAt, notes: r.notes })) })
}

// POST /api/saved { apiSlug }: toggles saved state
export async function POST(request) {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ error: 'Sign in to save APIs' }, { status: 401 })

  const { apiSlug } = await request.json().catch(() => ({}))
  const api = apiSlug ? await findApi(apiSlug, { select: { id: true } }) : null
  if (!api) return Response.json({ error: 'API not found' }, { status: 404 })

  const key = { userId_apiId: { userId: user.id, apiId: api.id } }
  const existing = await db.savedApi.findUnique({ where: key })
  if (existing) {
    await db.savedApi.delete({ where: key })
    return Response.json({ saved: false })
  }
  await db.savedApi.create({ data: { userId: user.id, apiId: api.id } })
  return Response.json({ saved: true })
}
