import { describe, it, expect, vi, beforeEach } from 'vitest'

// DNS is faked so these tests never touch the network
vi.mock('node:dns/promises', () => ({ lookup: vi.fn() }))
const { lookup } = await import('node:dns/promises')
const { isPublicUrl, isPublicHost } = await import('../../lib/netguard.js')

describe('netguard: SSRF guard for the playground proxy', () => {
  beforeEach(() => { lookup.mockReset() })

  it.each([
    ['loopback', 'http://127.0.0.1/'],
    ['loopback, other address in 127/8', 'http://127.1.2.3/'],
    ['loopback written as one decimal number', 'http://2130706433/'],
    ['loopback written in hex', 'http://0x7f.1/'],
    ['cloud metadata endpoint', 'http://169.254.169.254/latest/meta-data/'],
    ['private 10/8', 'http://10.0.0.5/'],
    ['private 172.16/12', 'http://172.16.0.1/'],
    ['private 192.168/16', 'http://192.168.1.1/'],
    ['carrier-grade NAT', 'http://100.64.0.1/'],
    ['unspecified address', 'http://0.0.0.0/'],
    ['IPv6 loopback', 'http://[::1]/'],
    ['IPv6 unspecified', 'http://[::]/'],
    ['IPv6 unique-local', 'http://[fd00::1]/'],
    ['IPv6 link-local', 'http://[fe80::1]/'],
    ['IPv4-mapped IPv6 loopback', 'http://[::ffff:127.0.0.1]/'],
    ['IPv4-mapped IPv6 metadata', 'http://[::ffff:169.254.169.254]/'],
    ['localhost name', 'http://localhost:3000/'],
    ['subdomain of localhost', 'http://app.localhost/'],
    ['.internal name', 'http://metadata.google.internal/'],
    ['.local name', 'http://printer.local/'],
  ])('blocks %s', async (_label, url) => {
    expect(await isPublicUrl(url)).toBe(false)
  })

  it('never resolves DNS for literal private addresses', async () => {
    await isPublicUrl('http://10.0.0.1/')
    expect(lookup).not.toHaveBeenCalled()
  })

  it.each([
    ['file URL', 'file:///etc/passwd'],
    ['ftp URL', 'ftp://8.8.8.8/'],
    ['javascript URL', 'javascript:alert(1)'],
    ['credentials in the URL', 'http://user:pass@8.8.8.8/'],
    ['not a URL', 'not a url'],
  ])('rejects %s', async (_label, url) => {
    expect(await isPublicUrl(url)).toBe(false)
  })

  it('allows a public IP over http and https', async () => {
    expect(await isPublicUrl('http://8.8.8.8/')).toBe(true)
    expect(await isPublicUrl('https://8.8.8.8/path?q=1')).toBe(true)
  })

  it('httpsOnly refuses plain http', async () => {
    expect(await isPublicUrl('http://8.8.8.8/', { httpsOnly: true })).toBe(false)
    expect(await isPublicUrl('https://8.8.8.8/', { httpsOnly: true })).toBe(true)
  })

  it('allows a hostname whose every address is public', async () => {
    lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }, { address: '2606:2800:220:1::1', family: 6 }])
    expect(await isPublicUrl('https://example.com/')).toBe(true)
  })

  it('blocks a hostname if any of its addresses is private (DNS pointing inward)', async () => {
    lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }])
    expect(await isPublicUrl('https://sneaky.example/')).toBe(false)
  })

  it('blocks a hostname that does not resolve', async () => {
    lookup.mockImplementation(async () => { throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }) })
    expect(await isPublicHost('nowhere.invalid')).toBe(false)
  })

  it('blocks a hostname that resolves to nothing', async () => {
    lookup.mockResolvedValue([])
    expect(await isPublicHost('empty.example')).toBe(false)
  })

  // NAT64 (64:ff9b::/96, and 64:ff9b:1::/48 for local use) embeds an IPv4
  // address; on a NAT64 network 64:ff9b::7f00:1 reaches 127.0.0.1.
  it('blocks NAT64 addresses that embed an IPv4 address', async () => {
    expect(await isPublicUrl('http://[64:ff9b::7f00:1]/')).toBe(false)
    expect(await isPublicUrl('http://[64:ff9b::a9fe:a9fe]/')).toBe(false)
    expect(await isPublicUrl('http://[64:ff9b:1::a00:1]/')).toBe(false)
  })

  it('still allows ordinary public IPv6 addresses', async () => {
    expect(await isPublicUrl('https://[2606:4700:4700::1111]/')).toBe(true)
    expect(await isPublicUrl('https://[2001:4860:4860::8888]/')).toBe(true)
  })
})
