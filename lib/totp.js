/**
 * Time-based one-time passwords (RFC 6238, the codes authenticator apps show):
 * HMAC-SHA1 over the 30-second step counter, 6 digits. Built on node:crypto,
 * no dependency. Recovery codes are random one-time codes stored as SHA-256.
 */
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const STEP_SECONDS = 30
const DIGITS = 6

export function base32Encode(buf) {
  let bits = 0, value = 0, out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0, value = 0
  const out = []
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** A new 160-bit secret, base32 as authenticator apps expect. */
export const newTotpSecret = () => base32Encode(randomBytes(20))

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS)

export function totpAt(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = mac[mac.length - 1] & 15
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS
  return String(n).padStart(DIGITS, '0')
}

/**
 * The step the code belongs to (one step of clock drift either way), or null.
 * Steps at or before `lastStep` are refused, so an observed code can't be replayed.
 */
export function verifyTotp(secret, code, lastStep = null) {
  const c = String(code || '').replace(/\s/g, '')
  if (!/^\d{6}$/.test(c)) return null
  const now = currentStep()
  for (const step of [now, now - 1, now + 1]) {
    if (lastStep != null && step <= lastStep) continue
    const expected = Buffer.from(totpAt(secret, step))
    if (timingSafeEqual(expected, Buffer.from(c))) return step
  }
  return null
}

export function otpauthUrl(secret, account, issuer = 'APIverse') {
  const label = encodeURIComponent(`${issuer}:${account}`)
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`
}

const hashCode = (code) => createHash('sha256').update(String(code).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex')

/** Eight one-time recovery codes like "k7m2q-9xw4p": shown once, stored hashed. */
export function newRecoveryCodes(count = 8) {
  const codes = Array.from({ length: count }, () => {
    const s = base32Encode(randomBytes(7)).toLowerCase().slice(0, 10)
    return `${s.slice(0, 5)}-${s.slice(5)}`
  })
  return { codes, hashes: codes.map(hashCode) }
}

/** Index of the matching stored hash, or -1. */
export function matchRecoveryCode(code, hashes) {
  const h = hashCode(code)
  return hashes.findIndex((x) => x === h)
}
