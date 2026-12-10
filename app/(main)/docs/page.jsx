import Link from 'next/link'
import styles from './docs.module.css'

export const metadata = {
  title: 'Docs · APIverse',
  description: 'How APIverse works: health checks, release tracking, alerts, Compose and the Playground.',
}

const TOC = [
  ['discover', 'Finding APIs'],
  ['health', 'Health data'],
  ['releases', 'Release radar'],
  ['alerts', 'Alerts'],
  ['webhooks', 'Webhooks'],
  ['compose', 'Compose'],
  ['playground', 'Playground'],
  ['limits', 'Limits'],
  ['api', 'Public API'],
]

export default function DocsPage() {
  return (
    <div className="page container">
      <div className={styles.layout}>
        <nav className={styles.toc} aria-label="On this page">
          <div className={styles.tocTitle}>Guide</div>
          {TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          <div className={styles.tocTitle} style={{ marginTop: 16 }}>Reference</div>
          <Link href="/docs/api">API reference</Link>
        </nav>

        <article className={styles.prose}>
          <h1>Documentation</h1>
          <p className={styles.lead}>How APIverse collects its data and how to use each part of the site. No account is needed to browse; sign in to save APIs, get alerts and use Compose and the Playground.</p>

          <h2 id="discover">Finding APIs</h2>
          <p>
            <Link href="/discover">Discover</Link> lists every API in the catalog with its current status, 30-day uptime and average response time.
            Type what you need in plain words, like “send transactional email” or “cheap LLM”. Results are ranked by meaning with AI, and fall back to keyword matching
            if no AI provider is available. Press <kbd className="kbd">/</kbd> anywhere to jump to search.
          </p>
          <p>Each API page has five tabs: an overview with pricing, live health, recent releases, documented endpoints and user reviews.</p>

          <h2 id="health">Health data</h2>
          <p>A monitor service checks every API on a schedule (every 15 minutes in production). Each check combines two signals:</p>
          <ul>
            <li><b>A direct request</b> to the API’s endpoint, timing DNS lookup, TCP connect, TLS handshake and time to first byte. Any HTTP response below 500 counts as up, because an API that answers 401 without a key is still working.</li>
            <li><b>The provider’s status page</b>, where one exists, filtered to the components relevant to that API.</li>
          </ul>
          <p>The worse of the two decides the status:</p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Status</th><th>Meaning</th></tr></thead>
              <tbody>
                <tr><td>Operational</td><td>Responding normally and no reported issues.</td></tr>
                <tr><td>Degraded</td><td>Responding slower than 3 seconds, answering with a server error other than 502–504, or the provider reports a minor incident.</td></tr>
                <tr><td>Down</td><td>No response or a 502, 503 or 504 even after a retry, or a major outage on the status page.</td></tr>
                <tr><td>Maintenance</td><td>The provider has scheduled maintenance in progress.</td></tr>
                <tr><td>Not monitored</td><td>The API has no public endpoint that can be checked.</td></tr>
              </tbody>
            </table>
          </div>
          <p>
            <b>Uptime</b> is the share of checks that were not down, over 30 and 90 days. <b>Response time</b> is the average and
            95th percentile over the last 24 hours. When a status changes, an incident is opened, and it closes automatically on recovery. The full picture for
            every API is on the <Link href="/observatory">Observatory</Link>.
          </p>

          <h2 id="releases">Release radar</h2>
          <p>
            Releases are read from the official SDK repositories of each provider every 6 hours. Pre-releases are skipped. Each release is classified:
          </p>
          <ul>
            <li><b>Breaking</b>: the notes explicitly say “breaking change”, or the version is a new major (for example 5.0.0) above every earlier major.</li>
            <li><b>Deprecation</b>: the notes announce something being deprecated or removed.</li>
            <li><b>Other release</b>: everything else, such as features and fixes.</li>
          </ul>
          <p>Summaries are written by AI where a model is configured, otherwise taken from the release notes. See them all on the <Link href="/radar">Radar</Link>.</p>

          <h2 id="alerts">Alerts</h2>
          <p>There are two kinds of alert:</p>
          <ul>
            <li><b>Per-API alerts</b> (signed in). On any API page choose <b>Get alerts</b>. Then, on your <Link href="/dashboard">Dashboard</Link>, choose what to be told about (downtime, breaking changes) and how (email, webhook).</li>
            <li><b>Catalog-wide email alerts</b> (no account). On the <Link href="/radar">Radar</Link>, enter an email to hear about breaking changes or deprecations across every API, optionally with a weekly digest.</li>
          </ul>
          <p>Each event is delivered once per destination, even if the monitor runs again.</p>

          <h2 id="webhooks">Webhooks</h2>
          <p>Webhook URLs must be public <code>https://</code> addresses. Slack and Discord incoming-webhook URLs get a formatted message. Any other URL receives a JSON <code>POST</code>:</p>
          <pre className="code-block">{`{
  "source": "apiverse",
  "event": "incident_open",          // or "incident_resolved", "changelog"
  "title": "Stripe is down",
  "text": "No response from https://api.stripe.com/v1 …",
  "link": "https://apiverse…/discover/stripe"
}`}</pre>
          <p>Respond with any 2xx status. Requests time out after 10 seconds and failures are recorded but not retried.</p>

          <h2 id="compose">Compose</h2>
          <p>
            <Link href="/compose">Compose</Link> turns a description like “charge a customer, then email a receipt” into a sequence of API calls. The model can
            only choose APIs that exist in the catalog, and the script is generated from each API’s real base URL. You can reorder or remove steps,
            copy the Node.js script, and save pipelines to your account. Always check each endpoint against the provider’s docs before running it.
          </p>

          <h2 id="playground">Playground</h2>
          <p>
            The <Link href="/playground">Playground</Link> sends HTTP requests through a server-side proxy so you can try APIs that do not allow browser
            requests. Keys you enter are forwarded for that request only and never stored. Requests to private or internal addresses are blocked,
            redirects are not followed, responses are capped at 512 KB, and requests time out after 15 seconds.
          </p>

          <h2 id="limits">Limits</h2>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Feature</th><th>Limit</th></tr></thead>
              <tbody>
                <tr><td>Search with AI ranking</td><td>60 per hour per IP (keyword search beyond that)</td></tr>
                <tr><td>Compose generations</td><td>25 per day per account</td></tr>
                <tr><td>Playground requests</td><td>200 per day per account</td></tr>
                <tr><td>Sign-ups</td><td>10 per hour per IP</td></tr>
              </tbody>
            </table>
          </div>

          <h2 id="api">Public API</h2>
          <p>The same data the site uses is available as JSON, without a key. See the <Link href="/docs/api">API reference</Link>.</p>
        </article>
      </div>
    </div>
  )
}
