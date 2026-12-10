'use client'

import { useState, useEffect, useRef, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { useRouter, usePathname } from 'next/navigation'
import { useSession, signOut } from 'next-auth/react'
import { Icon } from '@/components/ui'
import { useTypeahead } from '@/components/search/Typeahead'
import styles from './Navbar.module.css'

const NAV_LINKS = [
  { label: 'Discover', href: '/discover' },
  { label: 'Observatory', href: '/observatory' },
  { label: 'Radar', href: '/radar' },
  { label: 'Compose', href: '/compose' },
  { label: 'Playground', href: '/playground' },
]

export function Logo() {
  return (
    <Link href="/" className={styles.logo} aria-label="APIverse home">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="1" y="1" width="22" height="22" rx="6" fill="currentColor" />
        <path d="M5 12.5h3l2-4.5 3.5 8 2-3.5H19" stroke="var(--bg)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>APIverse</span>
    </Link>
  )
}

// The theme lives on <html data-theme> (set before paint by the root layout) or follows the OS
function subscribeTheme(onChange) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  const media = matchMedia('(prefers-color-scheme: light)')
  media.addEventListener('change', onChange)
  return () => { observer.disconnect(); media.removeEventListener('change', onChange) }
}
const readTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')

function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => null)
  function toggle() {
    const next = theme === 'light' ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('theme', next) } catch {}
  }
  return (
    <button className="btn btn-ghost btn-icon" onClick={toggle} aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`} title="Toggle theme">
      <Icon name={theme === 'light' ? 'moon' : 'sun'} />
    </button>
  )
}

function UserMenu({ session }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const name = session?.user?.name || session?.user?.email?.split('@')[0] || 'Account'

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])

  return (
    <div className={styles.userMenu} ref={ref}>
      <button className={styles.avatarBtn} onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Account menu">
        {session?.user?.image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={session.user.image} alt="" className={styles.avatar} referrerPolicy="no-referrer" />
          : <span className={styles.avatar}>{name.charAt(0).toUpperCase()}</span>}
      </button>
      {open && (
        <div className={styles.dropdown} role="menu">
          <div className={styles.dropdownHeader}>
            <div className={styles.dropdownName}>{name}</div>
            <div className={styles.dropdownEmail}>{session?.user?.email}</div>
          </div>
          <Link href="/dashboard" className={styles.dropdownItem} onClick={() => setOpen(false)} role="menuitem">
            <Icon name="grid" size={15} /> Dashboard
          </Link>
          <button className={styles.dropdownItem} onClick={() => signOut({ callbackUrl: '/' })} role="menuitem">
            <Icon name="logout" size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export default function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [q, setQ] = useState('')
  const { data: session, status } = useSession()
  const router = useRouter()
  const pathname = usePathname()
  const searchRef = useRef(null)
  const desktopAhead = useTypeahead(q, { onPick: () => setQ('') })
  const mobileAhead = useTypeahead(mobileOpen ? q : '', { onPick: () => setQ('') })

  // Close the mobile menu after navigating
  const [menuPath, setMenuPath] = useState(pathname)
  if (menuPath !== pathname) {
    setMenuPath(pathname)
    setMobileOpen(false)
  }
  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [mobileOpen])

  // "/" focuses search
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function onSearch(e) {
    e.preventDefault()
    router.push(q.trim() ? `/discover?q=${encodeURIComponent(q.trim())}` : '/discover')
    setQ('')
    searchRef.current?.blur()
  }

  const isActive = (href) => pathname === href || pathname.startsWith(href + '/')

  return (
    <header className={styles.header}>
      <nav className={styles.nav}>
        <Logo />

        <ul className={styles.links}>
          {NAV_LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className={styles.link} aria-current={isActive(l.href) ? 'page' : undefined}>{l.label}</Link>
            </li>
          ))}
        </ul>

        <form className={styles.search} onSubmit={onSearch} role="search">
          <Icon name="search" size={15} />
          <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search APIs" aria-label="Search APIs" {...desktopAhead.inputProps} />
          <span className="kbd">/</span>
          {desktopAhead.list}
        </form>

        <div className={styles.actions}>
          <ThemeToggle />
          {status === 'loading' ? (
            <span className={styles.avatar} style={{ opacity: 0.3 }} />
          ) : session?.user ? (
            <UserMenu session={session} />
          ) : session?.mfaPending ? (
            <Link href="/signin/verify" className="btn btn-secondary btn-sm">Finish sign-in</Link>
          ) : (
            <div className={styles.authBtns}>
              <Link href="/signin" className="btn btn-ghost btn-sm">Sign in</Link>
              <Link href="/signup" className="btn btn-primary btn-sm">Sign up</Link>
            </div>
          )}
          <button className={`btn btn-ghost btn-icon ${styles.menuBtn}`} onClick={() => setMobileOpen(!mobileOpen)} aria-label="Menu" aria-expanded={mobileOpen}>
            <Icon name={mobileOpen ? 'x' : 'menu'} size={18} />
          </button>
        </div>
      </nav>

      {mobileOpen && (
        <div className={styles.mobile}>
          <form className={styles.mobileSearch} onSubmit={onSearch} role="search">
            <Icon name="search" size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search APIs" aria-label="Search APIs" {...mobileAhead.inputProps} />
            {mobileAhead.list}
          </form>
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={styles.mobileLink} aria-current={isActive(l.href) ? 'page' : undefined}>{l.label}</Link>
          ))}
          <Link href="/status" className={styles.mobileLink}>Status</Link>
          <div className={styles.mobileFooter}>
            {session?.user ? (
              <>
                <Link href="/dashboard" className="btn btn-secondary btn-block">Dashboard</Link>
                <button className="btn btn-ghost btn-block" onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button>
              </>
            ) : (
              <>
                <Link href="/signup" className="btn btn-primary btn-block">Create account</Link>
                <Link href="/signin" className="btn btn-secondary btn-block">Sign in</Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  )
}
