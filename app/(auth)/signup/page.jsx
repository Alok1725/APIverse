'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import OAuthButtons from '../OAuthButtons'
import PasswordField, { passwordOk } from '../PasswordField'
import styles from '../auth.module.css'

function SignUpForm() {
  const params = useSearchParams()
  const raw = params.get('callbackUrl')
  const callbackUrl = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/dashboard'
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!passwordOk(form.password)) return setError('Use at least 8 characters with a letter and a number.')
    setLoading(true)
    try {
      const reg = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await reg.json().catch(() => ({}))
      if (!reg.ok) return setError(data.error || 'Could not create the account.')
      setSentTo(form.email.trim())
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  if (sentTo) {
    return (
      <div className={styles.card}>
        <h1 className={styles.title}>Check your inbox</h1>
        <p className={styles.sub}>
          We sent a link to <b>{sentTo}</b>. Click it to confirm your email, then sign in with your password. The link works for 24 hours.
        </p>
        <p className="small muted">No email after a few minutes? Check spam, or sign in and use “Send the link again”.</p>
        <Link href="/signin" className="btn btn-primary" style={{ marginTop: 16 }}>Go to sign in</Link>
      </div>
    )
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Create your account</h1>
      <p className={styles.sub}>Free. Save APIs, get downtime and breaking-change alerts, and keep your pipelines.</p>

      <OAuthButtons callbackUrl={callbackUrl} />

      {error && <div className={`notice notice-bad ${styles.error}`} role="alert">{error}</div>}

      <form className={styles.form} onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="name">Name</label>
          <input id="name" className="input" autoComplete="name" required maxLength={80} value={form.name} onChange={set('name')} />
        </div>
        <div className="field">
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" autoComplete="email" required maxLength={254} value={form.email} onChange={set('email')} />
        </div>
        <PasswordField value={form.password} onChange={(password) => setForm({ ...form, password })} />
        <button className="btn btn-primary" disabled={loading}>{loading ? 'Creating account…' : 'Create account'}</button>
      </form>

      <p className={styles.legal}>
        By creating an account you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.
      </p>
      <p className={styles.alt}>Already have an account? <Link href="/signin">Sign in</Link></p>
    </div>
  )
}

export default function SignUpPage() {
  return <Suspense><SignUpForm /></Suspense>
}
