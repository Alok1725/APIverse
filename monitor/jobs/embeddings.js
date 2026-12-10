/**
 * Embeds catalog entries that have no stored vector yet (or all of them with
 * --force), in batches that stay under Gemini's free-tier limit of 100
 * embedding requests per minute. Each run embeds at most EMBED_MAX_PER_RUN
 * entries (monitored ones first), so a large import is spread over several
 * runs and stays under the free daily limit (about 1,000), leaving room for
 * search queries.
 */
import { db, log } from '../lib/util.js'
import { embeddingsEnabled, embeddingText, embedDocuments, toVectorLiteral } from '../../lib/ai/embeddings.js'

const BATCH = 40
const PAUSE_MS = 61_000
const MAX_PER_RUN = Number(process.env.EMBED_MAX_PER_RUN || 200)

export async function embeddingsJob({ force = process.argv.includes('--force') } = {}) {
  if (!embeddingsEnabled()) return { skipped: 'GEMINI_API_KEY not set' }

  const pending = force
    ? await db.$queryRaw`SELECT id FROM "Api" ORDER BY monitored DESC, "createdAt" LIMIT ${MAX_PER_RUN}`
    : await db.$queryRaw`SELECT id FROM "Api" WHERE embedding IS NULL ORDER BY monitored DESC, "createdAt" LIMIT ${MAX_PER_RUN}`
  if (!pending.length) return { embedded: 0, remaining: 0 }

  const apis = await db.api.findMany({
    where: { id: { in: pending.map((r) => r.id) } },
    select: { id: true, name: true, description: true, tags: true, category: true },
  })

  let embedded = 0
  let stopped = null
  for (let i = 0; i < apis.length; i += BATCH) {
    if (i > 0) {
      log('embeddings', `waiting ${PAUSE_MS / 1000}s for the per-minute quota`)
      await new Promise((r) => setTimeout(r, PAUSE_MS))
    }
    const chunk = apis.slice(i, i + BATCH)
    let vectors
    try {
      vectors = await embedDocuments(chunk.map(embeddingText))
    } catch (err) {
      // Free daily quota used up: keep what is done, the next run continues
      if (!/429|quota/i.test(err.message)) throw err
      stopped = 'Gemini daily quota reached'
      break
    }
    for (let j = 0; j < chunk.length; j++) {
      await db.$executeRaw`UPDATE "Api" SET embedding = ${toVectorLiteral(vectors[j])}::vector WHERE id = ${chunk[j].id}`
      embedded++
    }
  }
  const [{ n }] = await db.$queryRaw`SELECT count(*)::int AS n FROM "Api" WHERE embedding IS NULL`
  return stopped ? { embedded, remaining: n, stopped } : { embedded, remaining: n }
}
