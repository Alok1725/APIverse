import { describe, it, expect } from 'vitest'
import { hashPassword, verifyPassword, passwordProblem } from '../../lib/password.js'

describe('password hashing (scrypt)', () => {
  it('stores scrypt$N$salt$hash, never the password', async () => {
    const stored = await hashPassword('correct horse 42')
    expect(stored).toMatch(/^scrypt\$16384\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/)
    expect(stored).not.toContain('correct horse')
  })

  it('salts every hash', async () => {
    expect(await hashPassword('same-pass-1')).not.toBe(await hashPassword('same-pass-1'))
  })

  it('verifies the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('correct horse 42')
    expect(await verifyPassword('correct horse 42', stored)).toBe(true)
    expect(await verifyPassword('correct horse 43', stored)).toBe(false)
    expect(await verifyPassword('', stored)).toBe(false)
  })

  it.each([null, undefined, '', 42, 'bcrypt$x$y$z', 'scrypt$16384$', 'plaintext'])('refuses stored value %j', async (stored) => {
    expect(await verifyPassword('anything1', stored)).toBe(false)
  })
})

describe('passwordProblem', () => {
  it.each([
    ['abcd1234', null],
    ['correct horse 42', null],
    ['ab12', 'Password must be at least 8 characters.'],
    ['abcdefgh', 'Use a mix of letters and numbers.'],
    ['12345678', 'Use a mix of letters and numbers.'],
    ['a1'.repeat(101), 'Password is too long.'],
    [undefined, 'Password must be at least 8 characters.'],
    [12345678, 'Password must be at least 8 characters.'],
  ])('%j → %j', (input, expected) => {
    expect(passwordProblem(input)).toBe(expected)
  })
})
