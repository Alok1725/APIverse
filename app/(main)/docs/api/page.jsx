import Link from 'next/link'
import styles from '../docs.module.css'

export const metadata = {
  title: 'API reference · APIverse',
  description: 'Public JSON endpoints for the APIverse catalog, health data and releases.',
}

const CARD = `{
  "id": "stripe",              // slug, used in every other endpoint
  "name": "Stripe",
  "category": "payments",
  "categoryLabel": "Payments",
  "desc": "The complete payments platform…",
  "tags": ["payments", "billing"],
  "domain": "stripe.com",
  "status": "operational",     // operational | degraded | down | maintenance | unknown
  "uptime": 100,               // % over 30 days, null if never checked
  "latency": 329,              // average ms over 24 hours, null if never checked
  "lastCheckedAt": "2026-12-09T18:00:03.353Z",
  "rating": null,              // average review score, null without reviews
  "reviewCount": 0,
  "pricing": "usage",
  "isFeatured": true
}`

const ENDPOINTS = [
  {
    id: 'discover', method: 'GET', path: '/api/discover',
    desc: 'The catalog, one page at a time, plus categories with counts.',
    params: [
      ['category', 'Optional category id, e.g. payments, ai, email.'],
      ['sort', 'featured (default), uptime, latency, reviews or name.'],
      ['page', 'Page number, from 1.'],
      ['size', 'Results per page, 24 by default, at most 200.'],
      ['monitored', 'Set to 1 for health-checked APIs only.'],
    ],
    response: `{
  "apis": [ /* API cards, see above */ ],
  "total": 4332, "page": 1, "pages": 181, "pageSize": 24,
  "categories": [{ "id": "payments", "label": "Payments", "count": 39 }]
}`,
  },
  {
    id: 'suggest', method: 'GET', path: '/api/suggest',
    desc: 'Name suggestions while typing: APIs whose name, or a word in it, starts with the text.',
    params: [['q', 'The text typed so far, e.g. tw.']],
    response: `{
  "suggestions": [{ "id": "twilio", "name": "Twilio", "category": "Messaging", "domain": "twilio.com" }]
}`,
  },
  {
    id: 'search', method: 'POST', path: '/api/search',
    desc: 'Search by meaning. Ranked with AI when available (60 requests per hour per IP), keyword matching otherwise.',
    params: [['query', 'Body. What you are looking for, up to 200 characters.'], ['category', 'Body. Optional category id.']],
    response: `{
  "results": [ /* API cards, best match first */ ],
  "provider": "gemini"         // gemini or groq; null when keyword matching was used
}`,
  },
  {
    id: 'api', method: 'GET', path: '/api/apis/{slug}',
    desc: 'Full details of one API: descriptions, links, pricing, features and capabilities.',
    response: `{
  "api": { "slug": "stripe", "name": "Stripe", "baseUrl": "https://api.stripe.com/v1", "docsUrl": "…", … },
  "viewer": { "signedIn": false, "saved": false, "subscribed": false }
}`,
  },
  {
    id: 'health', method: 'GET', path: '/api/health',
    desc: 'Live health of one API with 30 days of daily history, the latest checks and incidents.',
    params: [['apiId', 'Required. The API slug.']],
    response: `{
  "status": "operational",
  "lastCheckedAt": "…",
  "uptime30d": 100, "uptime90d": 100,
  "avgLatency": 329, "p95Latency": 377,
  "ssl": { "expiresAt": "2027-05-19T23:59:59.000Z", "issuer": "DigiCert, Inc." },
  "sources": { "probe": "https://api.stripe.com/v1", "statusPage": null },
  "days": [{ "day": "2026-12-09", "checks": 96, "status": "operational", "uptime": 100, "latency": 331 }],
  "recent": [ /* latest checks with DNS, connect, TLS and TTFB timings */ ],
  "incidents": [ /* last 90 days */ ]
}`,
  },
  {
    id: 'observatory', method: 'GET', path: '/api/observatory',
    desc: 'Every API with its 30-day daily history, a summary and open incidents. Used by the Observatory page.',
    response: `{
  "apis": [ /* API cards, each with "days": [...] */ ],
  "summary": { "total": 88, "operational": 86, "degraded": 1, "down": 0, "medianLatency": 522, "openIncidents": 1 },
  "incidents": [ … ],
  "lastCheckedAt": "…"
}`,
  },
  {
    id: 'changelog', method: 'GET', path: '/api/changelog',
    desc: 'SDK releases across the catalog, newest first.',
    params: [
      ['type', 'Optional. breaking, deprecation or additive.'],
      ['api', 'Optional. Only releases for this API slug.'],
      ['limit', 'Optional. 1 to 100, default 40.'],
      ['cursor', 'Optional. The nextCursor from the previous page.'],
    ],
    response: `{
  "entries": [{
    "id": "…", "type": "breaking", "severity": "MAJOR",
    "api": "Stripe", "apiSlug": "stripe", "title": "v18.0.0", "version": "18.0.0",
    "summary": "…", "aiSummary": true, "date": "…", "url": "https://github.com/…"
  }],
  "nextCursor": "…",
  "stats": { "last30d": 199, … }
}`,
  },
  {
    id: 'endpoints', method: 'GET', path: '/api/endpoints',
    desc: 'Documented endpoints of one API, with parameters.',
    params: [['apiId', 'Required. The API slug.']],
    response: `{ "endpoints": [{ "method": "POST", "path": "/charges", "desc": "Create a charge", "params": [ … ] }] }`,
  },
  {
    id: 'reviews', method: 'GET', path: '/api/reviews',
    desc: 'User reviews of one API.',
    params: [['apiId', 'Required. The API slug.']],
    response: `{ "reviews": [ … ], "totalCount": 0, "avgRating": 0 }`,
  },
  {
    id: 'stats', method: 'GET', path: '/api/stats',
    desc: 'Catalog-wide numbers, as shown on the home page.',
    response: `{ "total": 88, "monitored": 87, "operational": 86, "openIncidents": 1, "changes7d": 74, "breaking7d": 4, "checks24h": 261, … }`,
  },
  {
    id: 'platform-status', method: 'GET', path: '/api/platform-status',
    desc: 'Status of APIverse’s own services, as shown on the status page.',
    response: `{ "overall": "operational", "components": [{ "id": "database", "name": "Database", "status": "operational", "detail": "…" }], "days": [ … ] }`,
  },
]

export default function ApiReferencePage() {
  return (
    <div className="page container">
      <div className={styles.layout}>
        <nav className={styles.toc} aria-label="Endpoints">
          <Link href="/docs" className={styles.tocTitle}>← Guide</Link>
          <a href="#card">API card</a>
          {ENDPOINTS.map((e) => <a key={e.id} href={`#${e.id}`}>{e.path.replace('/api/', '')}</a>)}
        </nav>

        <article className={styles.prose}>
          <h1>API reference</h1>
          <p className={styles.lead}>
            The data behind APIverse is available as JSON. These endpoints need no key and allow cross-origin reads from servers.
            Please cache responses: health data changes at most every 15 minutes and releases every 6 hours.
          </p>
          <p>Endpoints that change account data (saving APIs, alerts, Compose, the Playground) need a signed-in session and are not listed here.</p>

          <h2 id="card">API card</h2>
          <p>Most list endpoints return APIs in this shape:</p>
          <pre className="code-block">{CARD}</pre>

          <h2>Endpoints</h2>
          {ENDPOINTS.map((e) => (
            <section key={e.id} id={e.id} className={styles.endpoint} style={{ scrollMarginTop: 'calc(var(--nav-h) + 24px)' }}>
              <div className={styles.endpointHead}>
                <span className={styles.method}>{e.method}</span>
                <code className={styles.path}>{e.path}</code>
              </div>
              <div className={styles.endpointBody}>
                <p>{e.desc}</p>
                {e.params && (
                  <ul>
                    {e.params.map(([k, v]) => <li key={k}><code>{k}</code>: {v}</li>)}
                  </ul>
                )}
                <pre className="code-block">{e.response}</pre>
              </div>
            </section>
          ))}
        </article>
      </div>
    </div>
  )
}
