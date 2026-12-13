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

  // Wording from real releases that were missed (MaxMind 7.0.0, Mistral TypeScript SDK 3.0.0)
  it('bold "**Breaking**" labels and "(Breaking ⚠️)" are BREAKING', () => {
    expect(sev('v1.4.0', '* **Breaking** Dropped support for Node.js 18 and 20.', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '* `mistral.beta.connectors.deleteUserCredentials()`: **Removed** (Breaking ⚠️)', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '- `request.page` **Removed** (Breaking ⚠)', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '- Renamed `client.list` (breaking)', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '__Breaking__ the default timeout is now 10 s', ['v1.3.0'])).toBe('BREAKING')
  })

  // Wording from real releases that were wrongly flagged (Anthropic SDK 1.20.0, Sentry 11.22.0)
  it('ignores mentions that are not a breaking change in this release', () => {
    expect(sev('v1.20.0', '* **internal:** support per-branch baselines in breaking change detection', ['v1.19.0'])).toBe('MINOR')
    expect(sev('v1.4.0', 'This release ships the new `@sentry/mcp` package. It is in beta, so it may receive breaking changes in minor releases until it is stable.', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', '- chore(ci): run the breaking changes check on every PR', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', '* docs: explain how we label BREAKING CHANGES', ['v1.3.0'])).toBe('MINOR')
    expect(sev('v1.4.0', 'Added a breaking-change linter to the release workflow', ['v1.3.0'])).toBe('MINOR')
  })

  it('still finds a real break next to such mentions', () => {
    expect(sev('v1.4.0', '* **internal:** update the breaking change detection\n* **api:** BREAKING CHANGE: removed `/v1/jobs`', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', 'This is a breaking change in the beta `@sentry/mcp` package: `errorHints` are now required.', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', 'BREAKING CHANGES: this minor version includes breaking changes (A/B Testing V3 API).', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '- feat(schema): [breaking] Type \'DocumentContentDraft\' was removed', ['v1.3.0'])).toBe('BREAKING')
  })

  // What the monitor really classifies: GitHub's Atom feed HTML turned into plain text by feeds.js
  it('finds the same markers in feed text, where Markdown is gone', () => {
    expect(sev('v1.4.0', '• Breaking Dropped support for Node.js 18 and 20.', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', '• mistral.workflows.deployments.restartDeployment():  response Changed (Breaking ⚠️)', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', 'Breaking\n• Renamed the client', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.4.0', 'Breaking Changes 🛠\nThere are several breaking changes during the Checkout v72 upgrade', ['v1.3.0'])).toBe('BREAKING')
    expect(sev('v1.20.0', 'Chores\ninternal: support per-branch baselines in breaking change detection', ['v1.19.0'])).toBe('MINOR')
    expect(sev('v1.20.0', '• internal: update the breaking change detection', ['v1.19.0'])).toBe('MINOR')
  })

  it('a line that starts with the everyday word is not a label', () => {
    expect(sev('v1.2.4', '• Breaking long words now wrap instead of overflowing', ['v1.2.3'])).toBe('PATCH')
    expect(sev('v1.2.4', 'Fixed tabs breaking\nLayout is stable again', ['v1.2.3'])).toBe('PATCH')
  })

  it('internal and chore lines still count as deprecations', () => {
    expect(sev('v1.4.0', '* chore: deprecate the legacy upload endpoint', ['v1.3.0'])).toBe('MAJOR')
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

  // Plaid 45.0.0 was the oldest release in its feed, so there was nothing to compare it with
  it('a first-seen X.0.0 from 2 up is BREAKING', () => {
    expect(sev('45.0.0', '')).toBe('BREAKING')
    expect(sev('v2.0.0', '')).toBe('BREAKING')
    expect(sev('Meta Business SDK v26.0.0', 'The Meta Business SDK v26 release will be published shortly after Graph API v26.')).toBe('BREAKING')
  })

  it('a first-seen 1.0.0 is not: it can be the first release', () => {
    expect(sev('v1.0.0', '')).toBe('MINOR')
    expect(sev('v0.0.0', '')).toBe('MINOR')
  })

  it('a first-seen X.0.0 compares only with its own package in a monorepo feed', () => {
    // Older releases of another package don't count as history for this one
    expect(sev('@scope/new-pkg@3.0.0', '', ['@scope/other@5.2.1'])).toBe('BREAKING')
    // An older release of the same package that is higher is not a new major line
    expect(sev('v3.0.0', '', ['v4.1.0'])).toBe('MINOR')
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
