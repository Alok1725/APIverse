/**
 * Server-side request forgery guard: decides whether a URL may be fetched by
 * the server (Playground proxy, user webhooks). Resolves the hostname and
 * refuses any private, loopback, link-local or cloud-metadata address, which
 * also defeats DNS names pointing inward (127.0.0.1.nip.io) and numeric
 * spellings of local addresses.
 *
 * No path aliases here: the monitor imports this file directly with Node.
 */
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'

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

/** True when every address the host resolves to is public. */
export async function isPublicHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '')
  if (/^localhost$/i.test(host) || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local')) return false
  try {
    const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true })
    return addrs.length > 0 && addrs.every((a) => !PRIVATE.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))
  } catch {
    return false // does not resolve
  }
}

/** True for an http(s) URL (https only if asked) on a public host, without credentials in it. */
export async function isPublicUrl(url, { httpsOnly = false } = {}) {
  let u
  try { u = new URL(url) } catch { return false }
  if (httpsOnly ? u.protocol !== 'https:' : !/^https?:$/.test(u.protocol)) return false
  if (u.username || u.password) return false
  return isPublicHost(u.hostname)
}
