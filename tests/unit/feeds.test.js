import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFeed, isPrerelease, parseVersion } from '../../monitor/lib/feeds.js'

const respond = (body, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }))

describe('isPrerelease', () => {
  it.each([
    ['v1.2.0-beta.1', true],
    ['v2.0.0-rc.1', true],
    ['3.0.0-alpha', true],
    ['v15.1.0-canary.12', true],
    ['v1.5.0-preview', true],
    ['v1.2.3', false],
    ['Next.js v15.0.0', false],
    ['@clerk/nextjs@6.2.0', false],
    ['Release 2024.10.1', false],
    ['v4.1.0-lts', false],
  ])('%s → %s', (title, expected) => {
    expect(isPrerelease(title)).toBe(expected)
  })
})

describe('parseVersion', () => {
  it('reads major.minor.patch', () => {
    expect(parseVersion('v12.3.4')).toEqual({ major: 12, minor: 3, patch: 4, raw: '12.3.4' })
  })
  it('treats a missing patch as 0', () => {
    expect(parseVersion('Version 2.5')).toMatchObject({ major: 2, minor: 5, patch: 0 })
  })
  it('returns null when there is no version', () => {
    expect(parseVersion('Initial release')).toBeNull()
  })
})

describe('readFeed', () => {
  afterEach(() => vi.restoreAllMocks())

  it('parses a GitHub releases Atom feed, HTML stripped', async () => {
    respond(`<?xml version="1.0"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>tag:github.com,2008:Repository/1/v2.0.0</id>
          <title type="html">v2.0.0</title>
          <link rel="alternate" href="https://github.com/o/r/releases/tag/v2.0.0"/>
          <updated>2026-12-01T10:00:00Z</updated>
          <content type="html">&lt;h2&gt;Breaking&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Removed &lt;code&gt;foo&lt;/code&gt; &amp;amp; bar&lt;/li&gt;&lt;/ul&gt;</content>
        </entry>
        <entry>
          <id>tag:github.com,2008:Repository/1/v1.9.0</id>
          <title>v1.9.0</title>
          <link href="https://github.com/o/r/releases/tag/v1.9.0"/>
          <updated>2026-11-01T10:00:00Z</updated>
          <summary>Small fixes</summary>
        </entry>
      </feed>`)
    const items = await readFeed('https://github.com/o/r/releases.atom')
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({
      id: 'tag:github.com,2008:Repository/1/v2.0.0',
      title: 'v2.0.0',
      link: 'https://github.com/o/r/releases/tag/v2.0.0',
      body: 'Breaking\n• Removed foo & bar',
    })
    expect(items[0].published.toISOString()).toBe('2026-12-01T10:00:00.000Z')
    expect(items[1].body).toBe('Small fixes')
  })

  it('handles a feed with a single entry', async () => {
    respond(`<feed><entry><id>1</id><title>v1.0.0</title><updated>2026-01-01T00:00:00Z</updated></entry></feed>`)
    expect(await readFeed('https://x.test/feed')).toHaveLength(1)
  })

  it('parses RSS 2.0', async () => {
    respond(`<rss version="2.0"><channel>
      <item><guid>abc</guid><title> Release 3.1.0 </title><link>https://x.test/3.1.0</link>
        <pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate><description>&lt;p&gt;New endpoint&lt;/p&gt;</description></item>
    </channel></rss>`)
    const [item] = await readFeed('https://x.test/rss')
    expect(item).toMatchObject({ id: 'abc', title: 'Release 3.1.0', link: 'https://x.test/3.1.0', body: 'New endpoint' })
  })

  it('throws on an HTTP error', async () => {
    respond('nope', 404)
    await expect(readFeed('https://x.test/feed')).rejects.toThrow('feed HTTP 404')
  })

  it('throws on something that is not a feed', async () => {
    respond('<html><body>hi</body></html>')
    await expect(readFeed('https://x.test/feed')).rejects.toThrow('unrecognised feed format')
  })
})
