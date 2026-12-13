/**
 * Playground proxy — forwards requests server-side to avoid CORS.
 * API keys stay in the browser session and are never logged or stored.
 */

import { auth as getSession } from '@/auth'
import { dailyLimit, clientKey } from '@/lib/rateLimit'
import { resolvePublic, requestPinned } from '@/lib/netguard'

const DAILY = Number(process.env.PLAYGROUND_DAILY_LIMIT || 200)

const MAX_RESPONSE_BYTES = 512 * 1024 // 512 KB
const TIMEOUT_MS = 15_000

export async function POST(request) {
  const session = await getSession()
  if (!session?.user) return Response.json({ error: 'Sign in to use the Playground' }, { status: 401 })
  const quota = await dailyLimit('playground', session.user.email || clientKey(request), DAILY)
  if (!quota.ok) return Response.json({ error: `Daily limit of ${DAILY} requests reached. Try again tomorrow.` }, { status: 429 })

  let body
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { method = 'GET', url, headers = {}, body: reqBody, auth } = body

  // Validate URL
  if (!url || typeof url !== 'string') {
    return Response.json({ error: 'Missing url' }, { status: 400 })
  }

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return Response.json({ error: 'Invalid URL' }, { status: 400 })
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return Response.json({ error: 'Only http/https URLs are allowed' }, { status: 400 })
  }

  // Resolved and checked once; the request then connects to exactly this address (no DNS rebinding)
  const target = await resolvePublic(parsed.hostname)
  if (!target) {
    return Response.json({ error: 'Requests to private or internal addresses are not allowed' }, { status: 403 })
  }

  // Build headers
  const outHeaders = {}
  if (headers && typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      if (k && v) outHeaders[k] = String(v)
    }
  }

  // Apply auth
  if (auth?.type && auth.type !== 'none' && auth.value) {
    if (auth.type === 'bearer') {
      outHeaders['Authorization'] = `Bearer ${auth.value}`
    } else if (auth.type === 'apikey') {
      outHeaders['X-API-Key'] = auth.value
    } else if (auth.type === 'basic') {
      const encoded = Buffer.from(auth.value).toString('base64')
      outHeaders['Authorization'] = `Basic ${encoded}`
    }
  }

  const startTime = Date.now()
  const verb = String(method).toUpperCase()
  let outBody
  if (reqBody && !['GET', 'HEAD'].includes(verb)) {
    outBody = typeof reqBody === 'string' ? reqBody : JSON.stringify(reqBody)
    if (!Object.keys(outHeaders).some((k) => k.toLowerCase() === 'content-type')) {
      outHeaders['Content-Type'] = typeof reqBody === 'string' ? 'text/plain;charset=UTF-8' : 'application/json'
    }
  }

  try {
    // Redirects are not followed: a Location header is returned to the user instead
    const res = await requestPinned(url, target, { method: verb, headers: outHeaders, body: outBody, timeoutMs: TIMEOUT_MS, maxBytes: MAX_RESPONSE_BYTES })
    const elapsed = Date.now() - startTime
    const totalBytes = res.totalBytes
    const raw = res.body.toString('utf-8')
    const sizeLabel = totalBytes < 1024
      ? `${totalBytes} B`
      : `${(totalBytes / 1024).toFixed(1)} KB`

    // Collect response headers (safe subset)
    const respHeaders = {}
    const SAFE_RESP_HEADERS = [
      'content-type', 'x-request-id', 'x-ratelimit-limit', 'x-ratelimit-remaining',
      'x-ratelimit-reset', 'ratelimit-limit', 'ratelimit-remaining', 'ratelimit-reset',
      'cache-control', 'server', 'x-powered-by', 'x-api-version', 'location',
      'x-correlation-id', 'cf-ray', 'date', 'vary',
    ]
    for (const [k, v] of Object.entries(res.headers)) {
      if (SAFE_RESP_HEADERS.includes(k.toLowerCase())) {
        respHeaders[k] = Array.isArray(v) ? v.join(', ') : v
      }
    }

    // Try to pretty-print JSON
    let bodyText = raw
    try {
      bodyText = JSON.stringify(JSON.parse(raw), null, 2)
    } catch {
      // Not JSON — return as-is
    }

    return Response.json({
      status: res.status,
      statusText: res.statusText,
      time: elapsed,
      size: sizeLabel,
      body: bodyText,
      headers: respHeaders,
      remaining: quota.remaining,
    })
  } catch (err) {
    const elapsed = Date.now() - startTime

    if (err.name === 'AbortError') {
      return Response.json({
        status: 408,
        statusText: 'Request Timeout',
        time: elapsed,
        size: '0 B',
        body: JSON.stringify({ error: 'Request timed out after 15 seconds' }, null, 2),
        headers: {},
      })
    }

    return Response.json({
      status: 502,
      statusText: 'Bad Gateway',
      time: elapsed,
      size: '0 B',
      body: JSON.stringify({ error: err.message || 'Request failed' }, null, 2),
      headers: {},
    })
  }
}
