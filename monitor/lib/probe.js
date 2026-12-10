/**
 * HTTP probe with a timing breakdown (DNS → TCP connect → TLS → first byte)
 * and TLS certificate details. Uses node:http(s) directly because fetch()
 * does not expose connection timings or the peer certificate.
 */
import http from 'node:http'
import https from 'node:https'

const USER_AGENT = 'APIverse-Monitor/1.0 (+https://github.com/Alok1725/APIverse)'

/**
 * @returns {Promise<{ok:boolean, statusCode?:number, totalMs:number, dnsMs?:number,
 *   connectMs?:number, tlsMs?:number, ttfbMs?:number, error?:string,
 *   cert?:{validTo:Date, issuer:string}}>}
 */
export function probe(url, { timeoutMs = 10_000, method = 'GET' } = {}) {
  return new Promise((resolve) => {
    let u
    try { u = new URL(url) } catch { return resolve({ ok: false, totalMs: 0, error: 'invalid url' }) }

    const lib = u.protocol === 'http:' ? http : https
    const t0 = performance.now()
    const t = {}
    let settled = false
    const done = (r) => { if (!settled) { settled = true; resolve(r) } }
    const ms = (a, b) => (a != null && b != null ? Math.max(0, Math.round(b - a)) : undefined)

    const req = lib.request(u, {
      method,
      timeout: timeoutMs,
      // A fresh connection each time, so DNS/connect/TLS are actually measured
      agent: false,
      headers: { 'user-agent': USER_AGENT, accept: 'application/json, */*' },
    })

    req.on('socket', (socket) => {
      socket.once('lookup', () => { t.dns = performance.now() })
      socket.once('connect', () => { t.connect = performance.now() })
      socket.once('secureConnect', () => { t.tls = performance.now() })
    })

    req.on('response', (res) => {
      t.ttfb = performance.now()
      let cert
      try {
        const peer = res.socket.getPeerCertificate?.()
        if (peer?.valid_to) {
          cert = {
            validTo: new Date(peer.valid_to),
            issuer: peer.issuer?.O || peer.issuer?.CN || null,
          }
        }
      } catch { /* not TLS */ }

      // Drain a little of the body then stop; we only care about reachability
      res.resume()
      res.once('end', () => {})
      res.destroy()

      done({
        ok: res.statusCode < 500,
        statusCode: res.statusCode,
        totalMs: ms(t0, t.ttfb),
        dnsMs: ms(t0, t.dns),
        connectMs: ms(t.dns ?? t0, t.connect),
        tlsMs: ms(t.connect, t.tls),
        ttfbMs: ms(t.tls ?? t.connect, t.ttfb),
        cert,
      })
    })

    req.on('timeout', () => {
      req.destroy(new Error(`timeout after ${timeoutMs}ms`))
    })
    req.on('error', (err) => {
      done({ ok: false, totalMs: Math.round(performance.now() - t0), error: err.code || err.message })
    })
    req.end()
  })
}

/** Probe, retrying once on failure to avoid flagging a single blip as an outage. */
export async function probeWithRetry(url, opts) {
  const first = await probe(url, opts)
  if (first.ok) return first
  await new Promise((r) => setTimeout(r, 2000))
  const second = await probe(url, opts)
  return second.ok ? second : { ...second, retried: true }
}
