import { db } from '@/lib/db'
import { logoDomain } from '@/lib/catalog'

// DB severity → display type
function toType(severity, isBreaking) {
  if (isBreaking || severity === 'BREAKING') return 'breaking'
  if (severity === 'MAJOR') return 'deprecation'
  return 'additive'
}

const TYPE_WHERE = {
  breaking: { isBreaking: true },
  deprecation: { isBreaking: false, severity: 'MAJOR' },
  additive: { isBreaking: false, severity: { in: ['MINOR', 'PATCH'] } },
}

export async function GET(request) {
  const { searchParams } = new URL(request.url)
  const type = searchParams.get('type')
  const apiSlug = searchParams.get('api')
  const limit = Math.min(Number(searchParams.get('limit')) || 40, 100)
  const cursor = searchParams.get('cursor')

  const where = {
    ...(TYPE_WHERE[type] || {}),
    ...(apiSlug ? { api: { slug: apiSlug } } : {}),
  }

  try {
    const since30 = new Date(Date.now() - 30 * 86400000)
    const [entries, counts, last] = await Promise.all([
      db.changelog.findMany({
        where,
        orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        include: { api: { select: { slug: true, name: true, websiteUrl: true, docsUrl: true, baseUrl: true } } },
      }),
      Promise.all([
        db.changelog.count({ where: { publishedAt: { gte: since30 } } }),
        db.changelog.count({ where: { publishedAt: { gte: since30 }, ...TYPE_WHERE.breaking } }),
        db.changelog.count({ where: { publishedAt: { gte: since30 }, ...TYPE_WHERE.deprecation } }),
      ]),
      db.monitorRun.findFirst({ where: { job: 'changelog', ok: true }, orderBy: { startedAt: 'desc' }, select: { finishedAt: true } }),
    ])

    const hasMore = entries.length > limit
    const page = entries.slice(0, limit)

    return Response.json({
      entries: page.map((e) => ({
        id: e.id,
        type: toType(e.severity, e.isBreaking),
        severity: e.severity,
        api: e.api.name,
        apiSlug: e.api.slug,
        domain: logoDomain(e.api),
        title: e.title,
        version: e.version,
        summary: e.aiSummary || e.description,
        aiSummary: !!e.aiSummary,
        date: e.publishedAt,
        url: e.sourceUrl,
      })),
      nextCursor: hasMore ? page[page.length - 1].id : null,
      stats: { last30d: counts[0], breaking30d: counts[1], deprecations30d: counts[2] },
      lastCheckedAt: last?.finishedAt ?? null,
    })
  } catch (err) {
    console.error('[/api/changelog]', err)
    return Response.json({ entries: [], error: 'Database unavailable' }, { status: 503 })
  }
}
