/**
 * Server-side request forgery guard: decides whether a URL may be fetched by
 * the server (Playground proxy, user webhooks). Resolves the hostname and
 * refuses any private, loopback, link-local or cloud-metadata address, which
 * also defeats DNS names pointing inward (127.0.0.1.nip.io) and numeric
 * spellings of local addresses.
 *
 * Check and connection must use the same address: a DNS name can answer with
 * a public IP for the check and a private one a moment later (DNS rebinding).
 * So callers resolve once with resolvePublic() and connect with
 * requestPinned(), which never looks the name up again.
 *
 * No path aliases here: the monitor imports this file directly with Node.
 */
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import http from 'node:http'
import https from 'node:https'

const PRIVATE = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) {
  PRIVATE.addSubnet(net, bits, 'ipv4')
}
// IPv4-mapped IPv6 (::ffff:a.b.c.d) is matched by the IPv4 rules above; adding ::ffff:0:0/96 here would block every IPv4 address
// NAT64 prefixes (64:ff9b::/96, local-use 64:ff9b:1::/48) embed an IPv4 address: 64:ff9b::7f00:1 is 127.0.0.1
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['64:ff9b::', 96], ['64:ff9b:1::', 48]]) {
  PRIVATE.addSubnet(net, bits, 'ipv6')
}

/**
 * The address to connect to, { address, family }, when every address the host
 * resolves to is public; null when any is private or the name does not resolve.
 */
export async function resolvePublic(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '')
  if (/^localhost$/i.test(host) || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return null
  try {
    const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true })
    if (!addrs.length || addrs.some((a) => PRIVATE.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) return null
    return { address: addrs[0].address, family: addrs[0].family }
  } catch {
    return null // does not resolve
  }
}

/** True when every address the host resolves to is public. */
export async function isPublicHost(hostname) {
  return (await resolvePublic(hostname)) !== null
}

/** True for an http(s) URL (https only if asked) on a public host, without credentials in it. */
export async function isPublicUrl(url, { httpsOnly = false } = {}) {
  let u
  try { u = new URL(url) } catch { return false }
  if (httpsOnly ? u.protocol !== 'https:' : !/^https?:$/.test(u.protocol)) return false
  if (u.username || u.password) return false
  return isPublicHost(u.hostname)
}

// Set by the connection itself, never by the caller
const DROPPED_HEADERS = new Set(['host', 'content-length', 'connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authorization', 'proxy-connection'])

/**
 * One HTTP(S) request sent to `pinned` (from resolvePublic) instead of looking
 * the hostname up again. The Host header and the TLS certificate check still
 * use the hostname. Redirects are not followed. The body is read up to
 * maxBytes; totalBytes counts what arrived before reading stopped.
 *
 * @returns {Promise<{status:number, statusText:string, headers:object, body:Buffer, totalBytes:number, truncated:boolean}>}
 *   rejects with an error named AbortError after timeoutMs
 */
export function requestPinned(url, pinned, { method = 'GET', headers = {}, body, timeoutMs = 15_000, maxBytes = 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const lib = u.protocol === 'https:' ? https : http
    const outHeaders = {}
    for (const [k, v] of Object.entries(headers || {})) {
      if (k && v != null && !DROPPED_HEADERS.has(k.toLowerCase())) outHeaders[k] = String(v)
    }
    const payload = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body))
    if (payload) outHeaders['content-length'] = String(payload.length)

    let settled = false
    const finish = (fn, value) => { if (!settled) { settled = true; clearTimeout(timer); fn(value) } }
    const timer = setTimeout(() => {
      req.destroy(Object.assign(new Error(`timed out after ${timeoutMs} ms`), { name: 'AbortError' }))
    }, timeoutMs)

    const req = lib.request(u, {
      method: String(method).toUpperCase(),
      headers: outHeaders,
      agent: false,
      // The only lookup this request makes: always the checked address
      lookup: (_host, opts, cb) => (opts?.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family)),
    }, (res) => {
      const chunks = []
      let totalBytes = 0
      let kept = 0
      const done = (truncated) => finish(resolve, {
        status: res.statusCode, statusText: res.statusMessage || '', headers: res.headers,
        body: Buffer.concat(chunks), totalBytes, truncated,
      })
      res.on('data', (chunk) => {
        totalBytes += chunk.length
        const room = maxBytes - kept
        if (chunk.length > room) {
          chunks.push(chunk.subarray(0, room))
          done(true)
          res.destroy()
          return
        }
        chunks.push(chunk)
        kept += chunk.length
      })
      res.on('end', () => done(false))
      res.on('error', (err) => finish(reject, err))
    })
    req.on('error', (err) => finish(reject, err))
    req.end(payload ?? undefined)
  })
}
