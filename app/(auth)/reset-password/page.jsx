'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import PasswordField, { passwordOk } from '../PasswordField'
import styles from '../auth.module.css'

function ResetForm() {
  const t = useSearchParams().get('t') || ''
  const [valid, setValid] = useState(null)
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!t) return
    fetch(`/api/auth/password/reset?t=${encodeURIComponent(t)}`).then((r) => r.json()).then((d) => setValid(!!d.valid)).catch(() => setValid(false))
  }, [t])

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!passwordOk(password)) return setError('Use at least 8 characters with a letter and a number.')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/password/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t, password }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return setError(d.error || 'Could not change the password.')
      setDone(true)
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (done) {
    return (
      <div className={styles.card}>
        <h1 className={styles.title}>Password changed</h1>
        <p className={styles.sub}>You’re signed out everywhere. Sign in with your new password.</p>
        <Link href="/signin" className="btn btn-primary" style={{ marginTop: 8 }}>Sign in</Link>
      </div>
    )
  }

  if (!t || valid === false) {
    return (
      <div className={styles.card}>
        <h1 className={styles.title}>Link didn’t work</h1>
        <p className={styles.sub}>Reset links work for 1 hour and only once.</p>
        <Link href="/forgot-password" className="btn btn-primary" style={{ marginTop: 8 }}>Send a new link</Link>
      </div>
    )
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Choose a new password</h1>
      <p className={styles.sub}>This signs you out on every device.</p>
      {error && <div className={`notice notice-bad ${styles.error}`} role="alert">{error}</div>}
      <form className={styles.form} onSubmit={submit}>
        <PasswordField label="New password" value={password} onChange={setPassword} />
        <button className="btn btn-primary" disabled={loading || valid === null}>{loading ? 'Saving…' : 'Change password'}</button>
      </form>
    </div>
  )
}

export default function ResetPasswordPage() {
  return <Suspense><ResetForm /></Suspense>
}
