/**
 * Fixed-window rate limiting on Redis (Upstash free tier), with the in-memory
 * fallback from lib/redis.js in local development. Enforced on the server, so
 * it cannot be bypassed by clearing browser storage.
 */
import { redis } from './redis'

export async function rateLimit(key, limit, windowSeconds) {
  const bucket = Math.floor(Date.now() / 1000 / windowSeconds)
  const k = `rl:${key}:${bucket}`
  try {
    const count = await redis.incr(k)
    if (count === 1) await redis.expire(k, windowSeconds)
    return { ok: count <= limit, count, limit, remaining: Math.max(0, limit - count) }
  } catch {
    return { ok: true, count: 0, limit, remaining: limit } // fail open if Redis is down
  }
}

/** Daily quota per user (or per IP for anonymous callers). */
export function dailyLimit(feature, id, limit) {
  return rateLimit(`${feature}:${id}`, limit, 24 * 3600)
}

/**
 * The caller's IP. Render sits behind Cloudflare, which sets CF-Connecting-IP
 * (and True-Client-IP) itself and overwrites any value the client sends. The
 * first X-Forwarded-For entry is whatever the client chose to send, so it is
 * only a last resort; trusting it would let anyone dodge every limit.
 */
export function clientKey(request) {
  const h = (name) => request.headers.get(name)?.trim()
  const fwd = h('x-forwarded-for')
  return h('cf-connecting-ip') || h('true-client-ip') || h('x-real-ip') || (fwd ? fwd.split(',')[0].trim() : null) || 'local'
}
