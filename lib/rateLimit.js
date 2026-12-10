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

export function clientKey(request) {
  const fwd = request.headers.get('x-forwarded-for')
  return (fwd ? fwd.split(',')[0] : request.headers.get('x-real-ip')) || 'local'
}
