import { db } from '@/lib/db'
import { toCard, CARD_SELECT, categoryLabel } from '@/lib/catalog'

const PAGE_SIZE = 24

const SORTS = {
  // Most used first (see monitor/jobs/rank.js)
  featured: [{ popularity: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }],
  uptime: [{ uptime30d: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }],
  latency: [{ avgLatency: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }],
  reviews: [{ reviews: { _count: 'desc' } }, { popularity: { sort: 'asc', nulls: 'last' } }],
  name: [{ name: 'asc' }],
}

export async function GET(request) {
  const { searchParams } = new URL(request.url)
  const category = searchParams.get('category')
  const sort = SORTS[searchParams.get('sort')] ? searchParams.get('sort') : 'featured'
  const size = Math.min(200, Math.max(1, Number.parseInt(searchParams.get('size'), 10) || PAGE_SIZE))
  const where = {
    ...(category && category !== 'all' ? { category } : {}),
    ...(searchParams.get('monitored') === '1' ? { monitored: true } : {}),
  }

  try {
    const total = await db.api.count({ where })
    const pages = Math.max(1, Math.ceil(total / size))
    const page = Math.min(pages, Math.max(1, Number.parseInt(searchParams.get('page'), 10) || 1))

    const [apis, groups, monitored, operational] = await Promise.all([
      db.api.findMany({ where, orderBy: SORTS[sort], skip: (page - 1) * size, take: size, select: CARD_SELECT }),
      db.api.groupBy({ by: ['category'], _count: { _all: true } }),
      db.api.count({ where: { monitored: true } }),
      db.api.count({ where: { currentStatus: 'OPERATIONAL' } }),
    ])

    const categories = groups
      .map((g) => ({ id: g.category, label: categoryLabel(g.category), count: g._count._all }))
      .sort((a, b) => b.count - a.count)

    return Response.json({
      apis: apis.map(toCard),
      total,
      page,
      pages,
      pageSize: size,
      categories,
      catalogTotal: categories.reduce((n, c) => n + c.count, 0),
      monitored,
      operational,
    })
  } catch (err) {
    console.error('[/api/discover]', err)
    return Response.json({ apis: [], categories: [], total: 0, pages: 1, page: 1, error: 'Database unavailable' }, { status: 503 })
  }
}
