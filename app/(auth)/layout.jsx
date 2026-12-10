import Link from 'next/link'
import { Logo } from '@/components/layout/Navbar'
import styles from './auth.module.css'

export default function AuthLayout({ children }) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Logo />
        <Link href="/discover" className="small">Browse APIs without an account →</Link>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.foot}>
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/status">Status</Link>
      </footer>
    </div>
  )
}
