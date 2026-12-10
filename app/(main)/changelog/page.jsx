import Link from 'next/link'
import styles from './changelog.module.css'

export const metadata = {
  title: 'Changelog · APIverse',
  description: 'What changed in APIverse, release by release.',
}

const RELEASES = [
  {
    version: '0.2',
    date: 'December 2026',
    title: 'Live monitoring and a new interface',
    groups: [
      ['Monitoring', [
        'A monitor service now checks every API in the catalog on a schedule: a direct HTTP probe with DNS, connect, TLS and first-byte timings, cross-checked with the provider’s official status page.',
        'Incidents open and resolve automatically. Uptime (30 and 90 days), average and p95 response times are computed from real checks.',
        'TLS certificate expiry is tracked for each API.',
        'Runs on GitHub Actions every 15 minutes, or as a long-running service.',
      ]],
      ['Release radar', [
        'Releases are read from the official SDK repositories and classified as breaking, deprecation or other release.',
        'AI-written summaries where a model is configured.',
      ]],
      ['Alerts', [
        'Per-API alerts for downtime and breaking changes, by email or webhook (Slack, Discord or any https endpoint).',
        'Catalog-wide email alerts and a weekly digest from the Radar page.',
      ]],
      ['Product', [
        'New, calmer interface with light and dark themes, built to work on phones as well as desktops.',
        'Compose generates pipelines only from APIs in the catalog, with reorderable steps, a runnable script, and saved pipelines.',
        'Dashboard shows activity on your APIs, alert settings and saved pipelines.',
        'Sample data was removed: every number on the site now comes from the monitor or from users.',
      ]],
      ['Security', [
        'Passwords are now required and stored as scrypt hashes.',
        'The Playground proxy blocks private and internal addresses and no longer follows redirects.',
        'Server-side rate limits on search, Compose, Playground, sign-up and alerts.',
        'Responses in the Playground are escaped before display.',
      ]],
    ],
  },
  {
    version: '0.1',
    date: 'May 2026',
    title: 'First release',
    groups: [
      ['Product', [
        'Catalog of 88 APIs with search, categories and detail pages.',
        'Sign-in with email, GitHub or Google.',
        'API Playground for sending requests from the browser through a proxy.',
        'Compose: describe a workflow and get an AI-suggested pipeline.',
      ]],
      ['Platform', [
        'Deployed on Render with Postgres (Supabase) and Redis (Upstash).',
        'Mobile layout fixes across the main pages.',
      ]],
    ],
  },
]

export default function ChangelogPage() {
  return (
    <div className="page container-narrow">
      <header className="page-header">
        <div>
          <h1>Changelog</h1>
          <p>Changes to APIverse itself. For changes to the APIs in the catalog, see the <Link href="/radar" className="link">Release radar</Link>.</p>
        </div>
      </header>

      <ol className={styles.list}>
        {RELEASES.map((r) => (
          <li key={r.version} className={styles.release}>
            <div className={styles.meta}>
              <span className={styles.version}>v{r.version}</span>
              <span className="small">{r.date}</span>
            </div>
            <div className={styles.body}>
              <h2 className={styles.title}>{r.title}</h2>
              {r.groups.map(([label, items]) => (
                <section key={label} className={styles.group}>
                  <h3 className={styles.groupLabel}>{label}</h3>
                  <ul className={styles.items}>
                    {items.map((t) => <li key={t}>{t}</li>)}
                  </ul>
                </section>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
