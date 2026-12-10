/**
 * Encrypts small secrets at rest (the 2FA secret) with AES-256-GCM. The key is
 * derived from the auth secret already in the environment, so a copy of the
 * database alone is not enough to generate someone's sign-in codes.
 * Changing NEXTAUTH_SECRET/AUTH_SECRET makes stored 2FA secrets unreadable:
 * users would then sign in with a recovery code and set 2FA up again.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

function key() {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET or NEXTAUTH_SECRET must be set')
  return createHash('sha256').update(`apiverse-secretbox:${secret}`).digest()
}

export function seal(plain) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.')
}

export function open(sealed) {
  const [v, iv, tag, data] = String(sealed || '').split('.')
  if (v !== 'v1' || !iv || !tag || !data) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}
