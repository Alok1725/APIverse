import { db } from '@/lib/db'
import { aiGateway } from '@/lib/ai/gateway'
import { embeddingsEnabled, embedQuery, toVectorLiteral } from '@/lib/ai/embeddings'
import { toCard, CARD_SELECT, currentUser } from '@/lib/catalog'
import { namedIn, nameContains } from '@/lib/nameIndex'
import { rateLimit, clientKey } from '@/lib/rateLimit'

const MAX_RESULTS = 30
const MIN_SIMILARITY = 0.6

/** Simple relevance score used when AI is unavailable (and to pre-rank). */
function keywordScore(card, terms) {
  const hay = `${card.name} ${card.desc} ${card.tags.join(' ')} ${card.categoryLabel}`.toLowerCase()
  let score = 0
  for (const t of terms) {
    if (card.name.toLowerCase().includes(t)) score += 5
    if (card.tags.some((x) => x.toLowerCase().includes(t))) score += 3
    if (hay.includes(t)) score += 1
  }
  if (card.popularity) score += 1 / Math.sqrt(card.popularity) // popular APIs break ties
  return score
}

/**
 * Rank the catalog by meaning: one embedding request for the query, then
 * cosine distance against the vectors the monitor stored in Api.embedding.
 * Returns slugs, best first, or null when this path is unavailable.
 */
async function vectorRank(query, category) {
  if (!embeddingsEnabled()) return null
  const v = toVectorLiteral(await embedQuery(query))
  const rows = category
    ? await db.$queryRaw`SELECT slug, 1 - (embedding <=> ${v}::vector) AS score FROM "Api"
        WHERE embedding IS NOT NULL AND category = ${category} ORDER BY embedding <=> ${v}::vector LIMIT 40`
    : await db.$queryRaw`SELECT slug, 1 - (embedding <=> ${v}::vector) AS score FROM "Api"
        WHERE embedding IS NOT NULL ORDER BY embedding <=> ${v}::vector LIMIT 40`
  if (!rows.length) return null
  const top = Number(rows[0].score)
  // Keep the clear matches, not the whole catalog. Below MIN_SIMILARITY nothing
  // embedded is really about the query (e.g. "pokemon" → Google Maps at 0.58).
  const keep = rows.filter((r) => Number(r.score) >= Math.max(top - 0.1, MIN_SIMILARITY))
  return keep.length ? keep.slice(0, 20).map((r) => r.slug) : null
}

/** Up to 200 entries mentioning any term in name, description or tags, scored in JS. */
async function keywordCandidates(terms, category) {
  if (!terms.length) return []
  const rows = await db.api.findMany({
    where: {
      ...(category ? { category } : {}),
      OR: terms.flatMap((t) => [
        { name: { contains: t, mode: 'insensitive' } },
        { description: { contains: t, mode: 'insensitive' } },
        { tags: { has: t } },
      ]),
    },
    orderBy: [{ popularity: { sort: 'asc', nulls: 'last' } }],
    take: 200,
    select: CARD_SELECT,
  })
  return rows
    .map(toCard)
    .map((c) => ({ c, s: keywordScore(c, terms) }))
    .filter((x) => x.s >= 1)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c)
}

async function cardsFor(slugs) {
  if (!slugs.length) return []
  const rows = await db.api.findMany({ where: { slug: { in: slugs } }, select: CARD_SELECT })
  const by = new Map(rows.map((r) => [r.slug, toCard(r)]))
  return slugs.map((s) => by.get(s)).filter(Boolean)
}

const STOP_WORDS = new Set(['a', 'an', 'and', 'or', 'the', 'to', 'of', 'in', 'on', 'for', 'with', 'by', 'from', 'my', 'me', 'i', 'we', 'our', 'that', 'this', 'it', 'is', 'are', 'be', 'can', 'api', 'apis', 'need', 'want', 'like', 'some', 'any', 'how', 'what', 'which'])

export async function POST(request) {
  let body
  try { body = await request.json() } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const query = String(body.query || '').trim().slice(0, 200)
  const category = body.category && body.category !== 'all' ? body.category : null
  if (!query) return Response.json({ results: [], provider: null })

  const terms = query.toLowerCase().split(/[^a-z0-9.+#-]+/).filter((t) => t.length > 1 && !STOP_WORDS.has(t))

  let named = []
  let byName = []
  let keyword = []
  try {
    // An API named in the query ("stripe webhooks") always comes first
    ;[named, byName, keyword] = await Promise.all([namedIn(query), nameContains(terms), keywordCandidates(terms, category)])
  } catch (err) {
    console.error('[/api/search]', err)
    return Response.json({ results: [], provider: null, error: 'Database unavailable' }, { status: 503 })
  }

  // Without AI: names containing a term first, then other keyword matches
  let ids = [...byName, ...keyword.map((c) => c.id)]
  let provider = null
  const limited = await rateLimit(`search:${clientKey(request)}`, 60, 3600)
  if (limited.ok) {
    // 1. Gemini embeddings stored in Postgres (one request per new query)
    try {
      const v = await vectorRank(query, category)
      if (v?.length) {
        // Entries not embedded yet (a fresh import) can still match by name
        ids = [...v, ...byName.slice(0, 10)]
        provider = 'gemini'
      }
    } catch (err) {
      console.warn('[/api/search] vector search failed:', err.message)
    }
    // 2. Otherwise an LLM ranks the best keyword candidates (Groq, then local Ollama)
    if (!provider && keyword.length > 1) {
      try {
        const pool = keyword.slice(0, 60)
        const ai = await aiGateway.semanticSearch(query, pool.map((c) => ({ ...c, description: c.desc })))
        if (ai.provider !== 'mock' && Array.isArray(ai.result) && ai.result.length) {
          ids = [...ai.result.map((r) => r.id), ...byName.slice(0, 10)]
          provider = ai.provider
        }
      } catch (err) {
        console.warn('[/api/search] AI search failed, using keyword search:', err.message)
      }
    }
  }

  const ordered = [...new Set([...named, ...ids])].slice(0, MAX_RESULTS)
  const results = await cardsFor(ordered).catch(() => [])

  // Record search history for signed-in users
  currentUser()
    .then((user) => user && db.searchHistory.create({
      data: { userId: user.id, query, provider: provider || 'keyword', results: results.length },
    }))
    .catch(() => {})

  return Response.json({ results, provider })
}
