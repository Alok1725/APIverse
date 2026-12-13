import { describe, it, expect } from 'vitest'
import { classifyRelease, extractiveSummary } from '../../monitor/lib/classify.js'

const sev = (title, body = '', older = []) => classifyRelease({ title, body }, older).severity

describe('classifyRelease: severity rules', () => {
  it('a new major line is BREAKING', () => {
    expect(classifyRelease({ title: 'v2.0.0', body: '' }, ['v1.9.3', 'v1.9.2'])).toEqual({ severity: 'BREAKING', isBreaking: true })
  })

  it('explicit breaking-change markers are BREAKING', () => {
    expect(sev('v1.4.0', 'BREAKING CHANGE: removed the v1 endpoints', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '### Breaking changes\n- renamed foo', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '[breaking] dropped Node 16', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', 'feat!: new auth\n\nBREAKING: tokens expire after 1 h', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '## Breaking\n- renamed foo', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', 'Breaking: the client now needs Node 20', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '⚠️ Breaking: dropped the v1 client', ['v1.3.0'])).toBe('BREAKING')
  })

  it('ignores negated breaking changes', () => {
    expect(sev('v1.4.0', 'No breaking changes in this release.', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', 'Shipped without any breaking changes.', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', 'A non-breaking change to retries.', ['v1.3.0'])).toBe('MINOR')
  })

  it('ignores "not a breaking change" and "isn\'t a breaking change"', () => {
    expect(sev('v1.4.0', 'This is not a breaking change.', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', 'This isn’t a breaking change.', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', "It's NOT A BREAKING CHANGE.", ['v1.3.0'])).toBe('MINOR')
  })

  it('does not treat the everyday word "breaking" as a breaking change', () => {
    expect(sev('v1.2.4', 'Fix layout breaking on Safari', ['v1.2.3'])).toBe('PATCH')
    expect(sev('v1.2.4', 'Stop breaking long URLs across lines', ['v1.2.3'])).toBe('PATCH')
  })

  it('deprecations are MAJOR, negated deprecations are not', () => {
    expect(sev('v1.4.0', 'Deprecated the /v1/users endpoint', ['v1.3.0'])).toBe('MAJOR')
    expect(sev('v1.4.0', 'The legacy SDK reaches end-of-life in June', ['v1.3.0'])).toBe('MAJOR')
    expect(sev('v1.4.0', 'No deprecations this time', ['v1.3.0'])).toBe('MINOR')
  })

  it('a patch bump on the same minor line is PATCH', () => {
    expect(sev('v1.4.1', 'Fixed a typo', ['v1.4.0'])).toBe('PATCH')
  })

  it('a minor bump is MINOR', () => {
    expect(sev('v1.10.0', 'New endpoint', ['v1.9.5'])).toBe('MINOR')
  })

  it('compares only releases of the same package in a monorepo feed', () => {
    const older = ['@clerk/nextjs@6.1.0', '@clerk/backend@1.9.0']
    expect(sev('@clerk/backend@2.0.0', '', older)).toBe('BREAKING')
    expect(sev('@clerk/nextjs@6.1.1', '', ['@clerk/backend@2.0.0', ...older])).toBe('PATCH')
  })

  it('a first-seen x.y.z release with z > 0 is a PATCH', () => {
    expect(sev('v1.0.1', '')).toBe('PATCH')
    expect(sev('v1.2.1', '')).toBe('PATCH')
  })

  it('a first-seen x.y.0 release stays MINOR, and markers still win', () => {
    expect(sev('v1.2.0', '')).toBe('MINOR')
    expect(sev('v1.2.1', 'Deprecated the old client')).toBe('MAJOR')
    expect(sev('v1.2.1', 'BREAKING CHANGE: renamed foo')).toBe('BREAKING')
  })
})

describe('extractiveSummary', () => {
  it('drops GitHub boilerplate, PR numbers and author credits', () => {
    const body = `## What's Changed
* Add retry support for idempotent requests by @alice in https://github.com/o/r/pull/12
* Fix crash when the response body is empty (#13)
**Full Changelog**: https://github.com/o/r/compare/v1...v2`
    expect(extractiveSummary(body)).toBe('Add retry support for idempotent requests · Fix crash when the response body is empty')
  })

  it('cuts long summaries with an ellipsis', () => {
    const s = extractiveSummary('x'.repeat(500), 50)
    expect(s).toHaveLength(50)
    expect(s.endsWith('…')).toBe(true)
  })

  it('returns an empty string for empty notes', () => {
    expect(extractiveSummary('')).toBe('')
    expect(extractiveSummary(null)).toBe('')
  })
})
