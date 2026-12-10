'use client'

import { useState } from 'react'
import Link from 'next/link'
import styles from '../auth.module.css'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth/password/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) return setError(d.error || 'Something went wrong.')
      setSent(true)
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (sent) {
    return (
      <div className={styles.card}>
        <h1 className={styles.title}>Check your inbox</h1>
        <p className={styles.sub}>If <b>{email.trim()}</b> has an APIverse account, a reset link is on its way. It works for 1 hour and only once.</p>
        <Link href="/signin" className="btn btn-secondary" style={{ marginTop: 8 }}>Back to sign in</Link>
      </div>
    )
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Reset your password</h1>
      <p className={styles.sub}>Enter your account’s email and we’ll send a link to choose a new password. This also works to add a password to a GitHub or Google account.</p>
      {error && <div className={`notice notice-bad ${styles.error}`} role="alert">{error}</div>}
      <form className={styles.form} onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <button className="btn btn-primary" disabled={loading}>{loading ? 'Sending…' : 'Send reset link'}</button>
      </form>
      <p className={styles.alt}><Link href="/signin">Back to sign in</Link></p>
    </div>
  )
}
