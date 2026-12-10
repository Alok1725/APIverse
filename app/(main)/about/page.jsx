import Link from 'next/link'
import { db } from '@/lib/db'
import { Icon } from '@/components/ui'
import styles from './about.module.css'

export const metadata = {
  title: 'About · APIverse',
  description: 'What APIverse is, where its data comes from, and how it is built.',
}
export const revalidate = 300

async function numbers() {
  try {
    const since = new Date(Date.now() - 86400000)
    const [apis, checks, releases, statusPages] = await Promise.all([
      db.api.count(),
      db.healthLog.count({ where: { checkedAt: { gte: since } } }),
      db.changelog.count({ where: { externalId: { not: null } } }),
      db.api.count({ where: { statusPageUrl: { not: null } } }),
    ])
    return { apis, checks, releases, statusPages }
  } catch {
    return null
  }
}

const SOURCES = [
  ['activity', 'Direct checks', 'Every API’s endpoint is requested on a schedule from a monitor service. DNS, connect, TLS and time-to-first-byte are recorded separately, along with the TLS certificate’s expiry.'],
  ['shield', 'Official status pages', 'Where a provider publishes a status page, it is read on every run and filtered to the components that matter for that API. The worse of the two signals wins.'],
  ['git', 'SDK releases', 'Releases come from each provider’s official SDK repositories on GitHub. Breaking changes and deprecations are flagged by rule, not guessed.'],
  ['bell', 'Alerts', 'When a status changes or a breaking release lands, subscribers are notified once by email or webhook.'],
]

const STACK = [
  ['Web app', 'Next.js and React, deployed on Render'],
  ['Database', 'PostgreSQL with pgvector (Supabase)'],
  ['Monitor', 'Node.js service, scheduled with GitHub Actions'],
  ['Search & Compose', 'Gemini, with Groq as fallback'],
  ['Cache & limits', 'Redis (Upstash)'],
  ['Email', 'Resend'],
]

export default async function AboutPage() {
  const n = await numbers()
  return (
    <div className="page container">
      <header className={styles.hero}>
        <h1>A catalog of APIs that tells you how they are actually doing.</h1>
        <p>
          Choosing an API means reading docs, pricing pages and status pages one tab at a time.
          APIverse puts that in one place and keeps it current: a curated catalog, live health
          from a real monitor, and a feed of the releases that could break your integration.
        </p>
      </header>

      {n && (
        <div className={styles.numbers}>
          <div><b className="tabular">{n.apis}</b><span>APIs in the catalog</span></div>
          <div><b className="tabular">{n.checks.toLocaleString()}</b><span>health checks in the last 24 hours</span></div>
          <div><b className="tabular">{n.statusPages}</b><span>official status pages read</span></div>
          <div><b className="tabular">{n.releases.toLocaleString()}</b><span>SDK releases tracked</span></div>
        </div>
      )}

      <section className={styles.section}>
        <h2>Where the data comes from</h2>
        <div className={styles.sources}>
          {SOURCES.map(([icon, title, text]) => (
            <div key={title} className={styles.source}>
              <span className={styles.icon}><Icon name={icon} size={16} /></span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
        <p className={styles.note}>
          Nothing on the site is sample data. If an API has not been checked yet it says so, and ratings appear only once people review.
        </p>
      </section>

      <section className={`${styles.section} ${styles.split}`}>
        <div>
          <h2>How it’s built</h2>
          <p className={styles.lead}>Every service runs on a free tier, so the project costs nothing to keep online.</p>
        </div>
        <dl className={`card ${styles.stack}`}>
          {STACK.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </section>

      <section className={styles.cta}>
        <div>
          <h2>Missing an API, or spotted something wrong?</h2>
          <p className="small">Suggestions and corrections go straight to the maintainer.</p>
        </div>
        <div className={styles.ctaActions}>
          <Link href="/contact" className="btn btn-primary">Get in touch</Link>
          <a href="https://github.com/Alok1725/APIverse" className="btn btn-secondary" target="_blank" rel="noreferrer"><Icon name="git" size={15} /> GitHub</a>
        </div>
      </section>
    </div>
  )
}
