import { db } from '@/lib/db'
import { currentUser, toCard, CARD_SELECT, logoDomain } from '@/lib/catalog'

// Most recent occurrence of each distinct query, newest first
function dedupe(searches) {
  const seen = new Set()
  return searches.filter((s) => {
    const k = s.query.trim().toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).slice(0, 8)
}

export async function GET() {
  const user = await currentUser().catch(() => null)
  if (!user) return Response.json({ authenticated: false })

  try {
    const [saved, subs, searches, reviewCount, compositions] = await Promise.all([
      db.savedApi.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, include: { api: { select: { ...CARD_SELECT, id: true } } } }),
      db.subscription.findMany({ where: { userId: user.id, isActive: true }, orderBy: { createdAt: 'desc' }, include: { api: { select: { ...CARD_SELECT, id: true } } } }),
      db.searchHistory.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 40 }),
      db.review.count({ where: { userId: user.id } }),
      db.composition.findMany({ where: { userId: user.id }, orderBy: { updatedAt: 'desc' }, take: 6, select: { id: true, name: true, description: true, updatedAt: true, workflow: true } }),
    ])

    // Activity for the APIs this user tracks (saved or subscribed)
    const trackedIds = [...new Set([...saved.map((s) => s.api.id), ...subs.map((s) => s.api.id)])]
    const since = new Date(Date.now() - 14 * 86400000)
    const [incidents, changes] = trackedIds.length
      ? await Promise.all([
          db.incident.findMany({ where: { apiId: { in: trackedIds }, startedAt: { gte: since } }, orderBy: { startedAt: 'desc' }, take: 10, include: { api: { select: { slug: true, name: true } } } }),
          db.changelog.findMany({ where: { apiId: { in: trackedIds }, publishedAt: { gte: since } }, orderBy: { publishedAt: 'desc' }, take: 10, include: { api: { select: { slug: true, name: true, websiteUrl: true, docsUrl: true, baseUrl: true } } } }),
        ])
      : [[], []]

    return Response.json({
      authenticated: true,
      user: { name: user.name, email: user.email, createdAt: user.createdAt },
      counts: { saved: saved.length, alerts: subs.length, reviews: reviewCount, searches: dedupe(searches).length },
      saved: saved.map((s) => ({ ...toCard(s.api), savedAt: s.createdAt })),
      subscriptions: subs.map((s) => ({ ...toCard(s.api), alertOn: s.alertOn, channels: s.channels, webhook: s.webhook })),
      recentSearches: dedupe(searches).map((s) => ({ query: s.query, results: s.results, provider: s.provider, time: s.createdAt })),
      compositions: compositions.map((c) => ({ id: c.id, name: c.name, description: c.description, updatedAt: c.updatedAt, steps: c.workflow?.steps?.length ?? 0 })),
      activity: [
        ...incidents.map((i) => ({ kind: 'incident', id: i.id, at: i.startedAt, api: i.api.name, apiSlug: i.api.slug, title: i.title, status: i.status.toLowerCase(), resolvedAt: i.resolvedAt })),
        ...changes.map((c) => ({ kind: 'release', id: c.id, at: c.publishedAt, api: c.api.name, apiSlug: c.api.slug, domain: logoDomain(c.api), title: c.version || c.title, breaking: c.isBreaking, summary: c.aiSummary || c.description, url: c.sourceUrl })),
      ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 15),
    })
  } catch (err) {
    console.error('[/api/dashboard]', err)
    return Response.json({ authenticated: true, error: 'Database unavailable' }, { status: 503 })
  }
}
