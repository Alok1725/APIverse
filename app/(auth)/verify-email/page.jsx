'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import styles from '../auth.module.css'

function VerifyEmail() {
  const t = useSearchParams().get('t') || ''
  const [state, setState] = useState({ status: t ? 'busy' : 'error', error: t ? null : 'This link is incomplete. Open it from the email again.' })
  const sent = useRef(false)

  useEffect(() => {
    if (!t || sent.current) return
    sent.current = true // the link works once: don't send it twice in development's double render
    fetch('/api/auth/verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t }) })
      .then(async (res) => {
        const d = await res.json().catch(() => ({}))
        setState(res.ok ? { status: 'done' } : { status: 'error', error: d.error || 'This link didn’t work.' })
      })
      .catch(() => setState({ status: 'error', error: 'Something went wrong. Reload the page to try again.' }))
  }, [t])

  return (
    <div className={styles.card}>
      {state.status === 'busy' && <><h1 className={styles.title}>Confirming…</h1><p className={styles.sub}>One moment.</p></>}
      {state.status === 'done' && (
        <>
          <h1 className={styles.title}>Email confirmed</h1>
          <p className={styles.sub}>Your account is ready. Sign in with the password you chose.</p>
          <Link href="/signin" className="btn btn-primary" style={{ marginTop: 8 }}>Sign in</Link>
        </>
      )}
      {state.status === 'error' && (
        <>
          <h1 className={styles.title}>Link didn’t work</h1>
          <div className={`notice notice-bad ${styles.error}`} role="alert">{state.error}</div>
          <p className={styles.alt}>Sign in to get a new link, or <Link href="/signup">sign up again</Link>.</p>
        </>
      )}
    </div>
  )
}

export default function VerifyEmailPage() {
  return <Suspense><VerifyEmail /></Suspense>
}
