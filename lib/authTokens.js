/**
 * One-time links for email verification and password reset. The link carries
 * a 256-bit random token; the database keeps only its SHA-256, an expiry, the
 * user and (for sign-up) the pending password hash and name.
 *
 * Sign-up links each carry their own password, applied only when that link is
 * used: an unconfirmed account has no password, so someone who signs up with
 * another person's address can never end up knowing the password of the
 * account its owner confirms.
 */
import { createHash, randomBytes } from 'node:crypto'
import { db } from './db'

export const TOKEN_TTL = { verify: 24 * 3600 * 1000, reset: 3600 * 1000 }
const MAX_PENDING_SIGNUPS = 3

const hash = (t) => createHash('sha256').update(String(t)).digest('hex')
const looksValid = (t) => typeof t === 'string' && /^[\w-]{40,60}$/.test(t)

export async function createAuthToken(userId, type, data = null) {
  const token = randomBytes(32).toString('base64url')
  if (type === 'verify' && data) {
    // Keep the few newest sign-up links (each with its own password)
    const old = await db.authToken.findMany({ where: { userId, type }, orderBy: { createdAt: 'desc' }, skip: MAX_PENDING_SIGNUPS - 1, select: { id: true } })
    if (old.length) await db.authToken.deleteMany({ where: { id: { in: old.map((o) => o.id) } } })
  } else {
    await db.authToken.deleteMany({ where: { userId, type } }) // only the newest link works
  }
  await db.authToken.create({ data: { userId, type, tokenHash: hash(token), data: data ?? undefined, expiresAt: new Date(Date.now() + TOKEN_TTL[type]) } })
  return token
}

/** Returns { userId, data } and deletes the user's tokens of this type, or null when invalid or expired. */
export async function consumeAuthToken(token, type) {
  if (!looksValid(token)) return null
  const row = await db.authToken.findUnique({ where: { tokenHash: hash(token) } })
  if (!row || row.type !== type) return null
  await db.authToken.deleteMany({ where: { userId: row.userId, type } })
  return row.expiresAt > new Date() ? { userId: row.userId, data: row.data } : null
}

/** Checks a token without using it (to show the reset form only for a working link). */
export async function peekAuthToken(token, type) {
  if (!looksValid(token)) return false
  const row = await db.authToken.findUnique({ where: { tokenHash: hash(token) }, select: { type: true, expiresAt: true } })
  return !!row && row.type === type && row.expiresAt > new Date()
}

/** Pending sign-ups of a user that haven't expired, newest first. */
export function pendingSignups(userId) {
  return db.authToken.findMany({ where: { userId, type: 'verify', expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' }, select: { data: true } })
}
