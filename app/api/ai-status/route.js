/**
 * AI provider health check. Results are cached for 5 minutes so that visitors
 * cannot run up AI usage by refreshing, and no key material is ever returned.
 */
import { aiGateway } from '@/lib/ai/gateway'

let cache = null
const TTL_MS = 5 * 60 * 1000

async function check() {
  const providers = ['gemini', 'groq', 'mistral', 'gemma', 'ollama']
  const results = {}
  await Promise.all(providers.map(async (name) => {
    const provider = aiGateway.providers[name]
    const start = Date.now()
    try {
      const available = await provider.isAvailable()
      results[name] = { available, pingMs: Date.now() - start, model: provider.model || null }
    } catch {
      results[name] = { available: false, pingMs: Date.now() - start }
    }
  }))
  return {
    activeProvider: providers.find((p) => results[p].available) || null,
    providers: results,
    checkedAt: new Date().toISOString(),
  }
}

export async function GET() {
  if (!cache || Date.now() - cache.at > TTL_MS) cache = { at: Date.now(), data: await check() }
  return Response.json(cache.data)
}
