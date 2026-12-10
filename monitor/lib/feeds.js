/**
 * Fetch and parse RSS / Atom feeds (GitHub releases feeds are Atom).
 */
import { XMLParser } from 'fast-xml-parser'

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#text',
})

const text = (v) => (v == null ? '' : typeof v === 'object' ? (v['#text'] ?? '') : String(v))
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])

function stripHtml(html) {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** @returns {Promise<Array<{id:string,title:string,link:string|null,published:Date,body:string}>>} */
export async function readFeed(url, { timeoutMs = 15_000 } = {}) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': 'APIverse-Monitor/1.0', accept: 'application/atom+xml, application/rss+xml, application/xml' },
  })
  if (!res.ok) throw new Error(`feed HTTP ${res.status}`)
  const doc = parser.parse(await res.text())

  // Atom
  if (doc.feed) {
    return arr(doc.feed.entry).map((e) => {
      const link = arr(e.link).find((l) => !l['@rel'] || l['@rel'] === 'alternate')?.['@href'] ?? null
      return {
        id: text(e.id) || link,
        title: text(e.title).trim(),
        link,
        published: new Date(text(e.updated) || text(e.published)),
        body: stripHtml(text(e.content) || text(e.summary)),
      }
    })
  }

  // RSS 2.0
  if (doc.rss?.channel) {
    return arr(doc.rss.channel.item).map((i) => ({
      id: text(i.guid) || text(i.link),
      title: text(i.title).trim(),
      link: text(i.link) || null,
      published: new Date(text(i.pubDate)),
      body: stripHtml(text(i['content:encoded']) || text(i.description)),
    }))
  }

  throw new Error('unrecognised feed format')
}

const PRERELEASE = /(alpha|beta|rc|canary|nightly|preview|prototype|snapshot|dev|next)[.\-\d]*/i

export function isPrerelease(title) {
  // Only look at the version part, so "Next.js" style names are not dropped
  const version = (title.match(/v?\d+\.\d+(\.\d+)?[-.\w]*/) || [''])[0]
  return PRERELEASE.test(version)
}

export function parseVersion(title) {
  const m = title.match(/(\d+)\.(\d+)(?:\.(\d+))?/)
  return m ? { major: +m[1], minor: +m[2], patch: +(m[3] || 0), raw: m[0] } : null
}
