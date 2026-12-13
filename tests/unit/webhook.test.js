import { describe, it, expect, beforeEach, vi } from 'vitest'

// Scripted DNS and a recorded request: no network
const net = vi.hoisted(() => ({ answers: [], status: 200 }))
vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(async () => (net.answers.length > 1 ? net.answers.shift() : net.answers[0])),
}))
vi.mock('../../lib/netguard.js', async (importOriginal) => ({
  ...(await importOriginal()),
  requestPinned: vi.fn(async () => ({ status: net.status, statusText: '', headers: {}, body: Buffer.alloc(0), totalBytes: 0, truncated: false })),
}))
const { lookup } = await import('node:dns/promises')
const { requestPinned } = await import('../../lib/netguard.js')
const { sendWebhook } = await import('../../monitor/lib/notify.js')

const msg = { title: 'Stripe is down', text: 'Health check failed', link: 'https://apiverse.test/x', event: 'incident_open' }

describe('sendWebhook', () => {
  beforeEach(() => {
    net.answers = [[{ address: '93.184.216.34', family: 4 }]]
    net.status = 200
    requestPinned.mockClear()
    lookup.mockClear()
  })

  it('posts to the address it checked, never looking the name up again (DNS rebinding)', async () => {
    net.answers = [[{ address: '93.184.216.34', family: 4 }], [{ address: '127.0.0.1', family: 4 }]]
    await sendWebhook('https://hooks.example.com/abc', msg)
    expect(lookup).toHaveBeenCalledTimes(1)
    const [url, pinned, opts] = requestPinned.mock.calls[0]
    expect(url).toBe('https://hooks.example.com/abc')
    expect(pinned).toEqual({ address: '93.184.216.34', family: 4 })
    expect(JSON.parse(opts.body)).toEqual({ source: 'apiverse', ...msg })
  })

  it('formats for Slack and Discord', async () => {
    net.answers = [[{ address: '34.0.0.1', family: 4 }]]
    await sendWebhook('https://hooks.slack.com/services/x', msg)
    expect(JSON.parse(requestPinned.mock.calls[0][2].body)).toEqual({ text: '*Stripe is down*\nHealth check failed\nhttps://apiverse.test/x' })
    await sendWebhook('https://discord.com/api/webhooks/x', msg)
    expect(JSON.parse(requestPinned.mock.calls[1][2].body)).toEqual({ content: '**Stripe is down**\nHealth check failed\nhttps://apiverse.test/x' })
  })

  it('refuses a name that resolves inward, without sending', async () => {
    net.answers = [[{ address: '10.0.0.7', family: 4 }]]
    await expect(sendWebhook('https://hooks.example.com/abc', msg)).rejects.toThrow('not a public https address')
    expect(requestPinned).not.toHaveBeenCalled()
  })

  it.each(['http://hooks.example.com/abc', 'https://127.0.0.1/abc', 'https://user:pw@hooks.example.com/abc'])('refuses %s', async (url) => {
    await expect(sendWebhook(url, msg)).rejects.toThrow()
    expect(requestPinned).not.toHaveBeenCalled()
  })

  it('treats a non-2xx answer, including a redirect, as a failure', async () => {
    net.status = 302
    await expect(sendWebhook('https://hooks.example.com/abc', msg)).rejects.toThrow('webhook HTTP 302')
  })
})
