import { db } from '@/lib/db'
import { findApi, logoDomain, categoryLabel, currentUser } from '@/lib/catalog'

export async function GET(request, { params }) {
  const { apiId } = await params

  try {
    const api = await findApi(apiId, {
      include: {
        reviews: { select: { rating: true } },
        _count: { select: { changelogs: true, endpoints: true, subscriptions: true } },
      },
    })
    if (!api) return Response.json({ error: 'API not found' }, { status: 404 })

    // Count views without blocking the response
    db.api.update({ where: { id: api.id }, data: { viewCount: { increment: 1 } } }).catch(() => {})

    const user = await currentUser().catch(() => null)
    const [saved, sub] = user
      ? await Promise.all([
          db.savedApi.findUnique({ where: { userId_apiId: { userId: user.id, apiId: api.id } } }),
          db.subscription.findUnique({ where: { userId_apiId: { userId: user.id, apiId: api.id } } }),
        ])
      : [null, null]

    const ratings = api.reviews
    const { embedding, reviews, aiDocumentation, openApiSpec, ...rest } = api
    return Response.json({
      api: {
        ...rest,
        domain: logoDomain(api),
        categoryLabel: categoryLabel(api.category),
        rating: ratings.length ? Math.round((ratings.reduce((s, r) => s + r.rating, 0) / ratings.length) * 10) / 10 : null,
        reviewCount: ratings.length,
      },
      viewer: { signedIn: !!user, saved: !!saved, subscribed: !!sub?.isActive },
    })
  } catch (err) {
    console.error('[/api/apis]', err)
    return Response.json({ error: 'Database unavailable' }, { status: 503 })
  }
}
