import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  base32Encode, base32Decode, totpAt, verifyTotp, currentStep,
  otpauthUrl, newRecoveryCodes, matchRecoveryCode, newTotpSecret,
} from '../../lib/totp.js'

// RFC 6238 appendix B: the SHA-1 test secret is the ASCII string "12345678901234567890"
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'))

describe('base32', () => {
  it('encodes the RFC test secret the way authenticator apps expect', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  })

  it('round-trips random bytes', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 7])
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes)
  })

  it('decodes lower case with spaces, as users type it', () => {
    expect(base32Decode('gezd gnbv gy3t qojq')).toEqual(base32Decode('GEZDGNBVGY3TQOJQ'))
  })

  it('makes a fresh 160-bit secret each time', () => {
    const a = newTotpSecret()
    expect(base32Decode(a)).toHaveLength(20)
    expect(newTotpSecret()).not.toBe(a)
  })
})

describe('totpAt: RFC 6238 SHA-1 test vectors (last 6 digits)', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('at T=%i gives %s', (seconds, code) => {
    expect(totpAt(RFC_SECRET, Math.floor(seconds / 30))).toBe(code)
  })
})

describe('verifyTotp', () => {
  afterEach(() => vi.useRealTimers())
  const at = (seconds) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(seconds * 1000) }

  it('accepts the current code and returns its step', () => {
    at(1234567890)
    const step = currentStep()
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step))).toBe(step)
  })

  it('allows one step of clock drift either way', () => {
    at(1234567890)
    const step = currentStep()
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1))).toBe(step - 1)
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1))).toBe(step + 1)
  })

  it('refuses codes two or more steps away', () => {
    at(1234567890)
    const step = currentStep()
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 2))).toBeNull()
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 2))).toBeNull()
  })

  it('refuses a code from a step already used (no replay)', () => {
    at(1234567890)
    const step = currentStep()
    const code = totpAt(RFC_SECRET, step)
    expect(verifyTotp(RFC_SECRET, code, step)).toBeNull()
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), step - 1)).toBeNull()
    // a newer step is still fine after an older one was used
    expect(verifyTotp(RFC_SECRET, code, step - 1)).toBe(step)
  })

  it('accepts a code typed with a space', () => {
    at(1234567890)
    const code = totpAt(RFC_SECRET, currentStep())
    expect(verifyTotp(RFC_SECRET, `${code.slice(0, 3)} ${code.slice(3)}`)).not.toBeNull()
  })

  it.each([null, '', '12345', '1234567', 'abcdef', '12345a'])('rejects malformed code %j', (code) => {
    at(1234567890)
    expect(verifyTotp(RFC_SECRET, code)).toBeNull()
  })

  it('refuses the right code for a different secret', () => {
    at(1234567890)
    const other = newTotpSecret()
    expect(verifyTotp(other, totpAt(RFC_SECRET, currentStep()))).toBeNull()
  })
})

describe('otpauthUrl', () => {
  it('builds the URL authenticator apps scan from the QR code', () => {
    const url = otpauthUrl(RFC_SECRET, 'dev@example.com')
    expect(url).toBe(`otpauth://totp/APIverse%3Adev%40example.com?secret=${RFC_SECRET}&issuer=APIverse&algorithm=SHA1&digits=6&period=30`)
  })
})

describe('recovery codes', () => {
  it('makes eight distinct codes like "k7m2q-9xw4p", stored only as hashes', () => {
    const { codes, hashes } = newRecoveryCodes()
    expect(codes).toHaveLength(8)
    expect(new Set(codes).size).toBe(8)
    for (const c of codes) expect(c).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/)
    expect(hashes).toHaveLength(8)
    for (const h of hashes) expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(hashes.join()).not.toContain(codes[0])
  })

  it('matches a code regardless of case, dash or spaces', () => {
    const { codes, hashes } = newRecoveryCodes()
    expect(matchRecoveryCode(codes[3], hashes)).toBe(3)
    expect(matchRecoveryCode(codes[3].toUpperCase().replace('-', ' '), hashes)).toBe(3)
  })

  it('does not match an unknown or empty code', () => {
    const { hashes } = newRecoveryCodes()
    expect(matchRecoveryCode('aaaaa-bbbbb', hashes)).toBe(-1)
    expect(matchRecoveryCode('', hashes)).toBe(-1)
  })
})
