import { describe, it, expect } from 'vitest'
import { envVarFor, joinUrl, buildCode } from '../../lib/composeCode.js'

/** True if the generated script is valid JavaScript (compiled, never run). */
function compiles(code) {
  try {
    new Function(code.replace(/^export /m, ''))
    return true
  } catch {
    return false
  }
}

const step = (over = {}) => ({
  slug: 'stripe-api', api: 'Stripe', action: 'Create a charge', method: 'POST',
  path: '/v1/charges', baseUrl: 'https://api.stripe.com/v1', docsUrl: 'https://stripe.com/docs', ...over,
})

describe('envVarFor', () => {
  it.each([
    ['stripe-api', 'STRIPE_API_KEY'],
    ['open-weather-map', 'OPEN_WEATHER_MAP_API_KEY'],
    ['twilio', 'TWILIO_API_KEY'],
  ])('%s → %s', (slug, name) => {
    expect(envVarFor(slug)).toBe(name)
  })

  // 18 catalog slugs start with a digit (1inch, 0x, 1forge, …)
  it('always gives a valid JavaScript and shell name, even for slugs starting with a digit', () => {
    for (const slug of ['1inch', '0x', '1forge-finance-apis', '12happy']) {
      expect(envVarFor(slug)).toMatch(/^[A-Z_][A-Z0-9_]*$/)
    }
    expect(envVarFor('1inch')).toBe('_1INCH_API_KEY')
  })
})

describe('joinUrl', () => {
  it('does not double a version prefix the base URL already has', () => {
    expect(joinUrl('https://api.stripe.com/v1', '/v1/charges')).toBe('https://api.stripe.com/v1/charges')
    expect(joinUrl('https://api.stripe.com/v1/', '/v1')).toBe('https://api.stripe.com/v1')
  })

  it('joins a plain base and path', () => {
    expect(joinUrl('https://api.example.com/', '/users')).toBe('https://api.example.com/users')
    expect(joinUrl('https://api.example.com/v2', '/users')).toBe('https://api.example.com/v2/users')
  })

  it('does not treat /v10 as the /v1 prefix', () => {
    expect(joinUrl('https://api.example.com/v1', '/v10/users')).toBe('https://api.example.com/v1/v10/users')
  })

  it('shows a placeholder when the base URL is unknown', () => {
    expect(joinUrl(null, '/users')).toBe('https://<base-url>/users')
  })
})

describe('buildCode: the script users download from Compose', () => {
  it('generates valid JavaScript with one call per step', () => {
    const code = buildCode('Charge then text', [
      step(),
      step({ slug: 'twilio', api: 'Twilio', action: 'Send SMS', method: 'POST', path: '/2010-04-01/Messages', baseUrl: 'https://api.twilio.com' }),
    ])
    expect(compiles(code)).toBe(true)
    expect(code).toContain('// Required environment variables: STRIPE_API_KEY, TWILIO_API_KEY')
    expect(code).toContain('"https://api.stripe.com/v1/charges"')
    expect(code).toContain('previous: results.step1')
    expect(code.match(/await call\(/g)).toHaveLength(2)
  })

  it('sends no body for GET and DELETE', () => {
    const code = buildCode('Read', [step({ method: 'GET' })])
    expect(code).not.toContain('body: { ...input')
  })

  it('still compiles when a step uses an API whose slug starts with a digit', () => {
    const code = buildCode('Swap', [step({ slug: '1inch', api: '1inch' })])
    expect(compiles(code)).toBe(true)
    expect(code).toContain('key: process.env._1INCH_API_KEY,')
  })

  it('keeps step text and the pipeline name inside their comments', () => {
    // \u2028 and \u2029 end a line in JavaScript too, so a // comment stops there
    for (const breaker of ['\n', '\r\n', '\r', '\u2028', '\u2029']) {
      const code = buildCode(`Pipe${breaker}process.exit(2)`, [
        step({ action: `Create charge${breaker}process.exit(1)`, api: `Stripe${breaker}process.exit(3)`, docsUrl: `https://x.test${breaker}process.exit(4)` }),
      ])
      expect(code.split(/\r\n|[\n\r\u2028\u2029]/).some((line) => line.trim().startsWith('process.exit'))).toBe(false)
      expect(compiles(code)).toBe(true)
    }
  })

  it('only writes a known HTTP method into the script', () => {
    const code = buildCode('Pipeline', [step({ method: "POST', evil: '1" })])
    expect(code).toContain("method: 'POST',")
    expect(code).not.toContain('evil')
    expect(buildCode('Pipeline', [step({ method: 'patch' })])).toContain("method: 'PATCH',")
  })
})
