/**
 * Password hashing with Node's built-in scrypt (no native dependencies).
 * Format: scrypt$<N>$<saltB64>$<hashB64>
 */
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'

const N = 16384
const KEYLEN = 64

function derive(password, salt, n = N) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEYLEN, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key))
  })
}

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await derive(password, salt)
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false
  const [scheme, n, saltB64, hashB64] = stored.split('$')
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false
  const expected = Buffer.from(hashB64, 'base64')
  const key = await derive(password, Buffer.from(saltB64, 'base64'), Number(n) || N)
  return key.length === expected.length && timingSafeEqual(key, expected)
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters.'
  if (password.length > 200) return 'Password is too long.'
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) return 'Use a mix of letters and numbers.'
  return null
}
