/**
 * Gemini embeddings for catalog search.
 *
 * Catalog entries are embedded once by the monitor and stored in Api.embedding
 * (pgvector). A search then costs a single embedding request for the query, and
 * ranking happens in Postgres. This keeps search inside the Gemini free tier
 * (100 embedding requests per minute), where re-embedding the whole catalog on
 * every cold start would not.
 *
 * No path aliases here: the monitor imports this file directly with Node.
 */
import { GoogleGenerativeAI } from '@google/generative-ai'

export const EMBED_DIMS = 1536 // matches vector(1536) in prisma/schema.prisma
const MODEL = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001'

let client = null
function model() {
  if (!process.env.GEMINI_API_KEY) return null
  client ??= new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
  return client.getGenerativeModel({ model: MODEL })
}

export const embeddingsEnabled = () => !!process.env.GEMINI_API_KEY

/** The text an API is embedded from. Change it and re-run the monitor's `embeddings --force`. */
export function embeddingText(api) {
  return [api.name, api.description, (api.tags || []).join(', '), `Category: ${api.category}`].filter(Boolean).join('. ')
}

export const toVectorLiteral = (values) => `[${values.map((v) => Number(v).toFixed(7)).join(',')}]`

/** Embed catalog documents. Each text counts as one request against the per-minute quota. */
export async function embedDocuments(texts) {
  const m = model()
  if (!m) throw new Error('GEMINI_API_KEY not configured')
  const res = await m.batchEmbedContents({
    requests: texts.map((text) => ({
      content: { role: 'user', parts: [{ text }] },
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: EMBED_DIMS,
    })),
  })
  return res.embeddings.map((e) => e.values)
}

// Repeated queries ("email", "payments") are common: keep recent query vectors in memory
const QUERY_CACHE = new Map()
const QUERY_CACHE_MAX = 500

export async function embedQuery(text) {
  const key = text.trim().toLowerCase()
  if (QUERY_CACHE.has(key)) return QUERY_CACHE.get(key)
  const m = model()
  if (!m) throw new Error('GEMINI_API_KEY not configured')
  const res = await m.embedContent({
    content: { role: 'user', parts: [{ text }] },
    taskType: 'RETRIEVAL_QUERY',
    outputDimensionality: EMBED_DIMS,
  })
  const values = res.embedding.values
  if (QUERY_CACHE.size >= QUERY_CACHE_MAX) QUERY_CACHE.delete(QUERY_CACHE.keys().next().value)
  QUERY_CACHE.set(key, values)
  return values
}
