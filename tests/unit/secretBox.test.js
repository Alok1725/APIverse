import { describe, it, expect, afterEach } from 'vitest'
import { seal, open } from '../../lib/secretBox.js'

describe('secretBox: encrypts 2FA secrets at rest (AES-256-GCM)', () => {
  const original = process.env.AUTH_SECRET
  afterEach(() => { process.env.AUTH_SECRET = original; delete process.env.NEXTAUTH_SECRET })

  it('opens what it sealed', () => {
    const sealed = seal('JBSWY3DPEHPK3PXP')
    expect(sealed).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/)
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP')
    expect(open(sealed)).toBe('JBSWY3DPEHPK3PXP')
  })

  it('uses a fresh IV, so the same secret seals differently each time', () => {
    expect(seal('same')).not.toBe(seal('same'))
  })

  it('refuses tampered ciphertext', () => {
    const [v, iv, tag, data] = seal('JBSWY3DPEHPK3PXP').split('.')
    const flipped = (data[0] === 'A' ? 'B' : 'A') + data.slice(1)
    expect(open([v, iv, tag, flipped].join('.'))).toBeNull()
  })

  it('refuses a tampered auth tag', () => {
    const [v, iv, tag, data] = seal('x').split('.')
    const flipped = (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1)
    expect(open([v, iv, flipped, data].join('.'))).toBeNull()
  })

  it('cannot be opened once the auth secret changes', () => {
    const sealed = seal('JBSWY3DPEHPK3PXP')
    process.env.AUTH_SECRET = 'a-different-secret'
    expect(open(sealed)).toBeNull()
  })

  it('falls back to NEXTAUTH_SECRET', () => {
    delete process.env.AUTH_SECRET
    process.env.NEXTAUTH_SECRET = 'legacy-name'
    expect(open(seal('ok'))).toBe('ok')
  })

  it('refuses to seal without any auth secret', () => {
    delete process.env.AUTH_SECRET
    expect(() => seal('x')).toThrow(/AUTH_SECRET/)
  })

  it.each([null, undefined, '', 'garbage', 'v2.a.b.c', 'v1.only.three'])('returns null for %j', (input) => {
    expect(open(input)).toBeNull()
  })
})
