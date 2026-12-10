import Link from 'next/link'
import { Logo } from './Navbar'
import styles from './Footer.module.css'

const COLUMNS = [
  { title: 'Product', links: [['Discover', '/discover'], ['Observatory', '/observatory'], ['Radar', '/radar'], ['Compose', '/compose'], ['Playground', '/playground']] },
  { title: 'Resources', links: [['Documentation', '/docs'], ['API reference', '/docs/api'], ['Changelog', '/changelog'], ['System status', '/status']] },
  { title: 'Project', links: [['About', '/about'], ['Contact', '/contact'], ['Source on GitHub', 'https://github.com/Alok1725/APIverse']] },
  { title: 'Legal', links: [['Privacy', '/privacy'], ['Terms', '/terms'], ['Cookies', '/cookies']] },
]

export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <Logo />
          <p>Live health and release tracking for the APIs you build on.</p>
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title} className={styles.col}>
            <div className={styles.colTitle}>{col.title}</div>
            {col.links.map(([label, href]) => href.startsWith('http')
              ? <a key={href} href={href} target="_blank" rel="noreferrer">{label}</a>
              : <Link key={href} href={href}>{label}</Link>)}
          </div>
        ))}
      </div>
      <div className={styles.bottom}>
        <span>© {new Date().getFullYear()} APIverse</span>
        <span>Status data comes from direct checks and providers’ official status pages.</span>
      </div>
    </footer>
  )
}
