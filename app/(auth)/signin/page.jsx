'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import OAuthButtons from '../OAuthButtons'
import styles from '../auth.module.css'

function safeCallback(url) {
  // Only allow same-site paths, never an absolute URL to somewhere else
  return url && url.startsWith('/') && !url.startsWith('//') ? url : '/dashboard'
}

const URL_ERRORS = {
  OAuthEmailUnverified: 'That GitHub or Google account has no verified email address matching this one. Verify the email there, or sign in another way.',
}

function SignInForm() {
  const router = useRouter()
  const params = useSearchParams()
  const callbackUrl = safeCallback(params.get('callbackUrl'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const urlError = params.get('error')
  const [error, setError] = useState(urlError ? URL_ERRORS[urlError] || 'Sign-in failed. Please try again.' : '')
  const [unverified, setUnverified] = useState(false)
  const [resent, setResent] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError('')
    setUnverified(false)
    setLoading(true)
    try {
      const res = await signIn('credentials', { email, password, redirect: false })
      if (res?.error) {
        if (res.code === 'unverified') {
          setUnverified(true)
          setError('Confirm your email first: open the link we sent when you signed up.')
        } else if (res.code === 'rate_limited') {
          setError('Too many attempts. Wait 15 minutes, or reset your password.')
        } else {
          setError('Email or password is incorrect. If you signed up with GitHub or Google, use that button instead.')
        }
      } else {
        // With two-factor sign-in on, the next page asks for the code
        router.push(callbackUrl)
        router.refresh()
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  async function resend() {
    await fetch('/api/auth/verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) }).catch(() => {})
    setResent(true)
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Sign in</h1>
      <p className={styles.sub}>Track APIs, get alerts and save pipelines.</p>

      <OAuthButtons callbackUrl={callbackUrl} />

      {error && (
        <div className={`notice notice-bad ${styles.error}`} role="alert">
          {error}{' '}
          {unverified && (resent
            ? <span>A new link is on its way.</span>
            : <button type="button" className="link" onClick={resend} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}>Send the link again</button>)}
        </div>
      )}

      <form className={styles.form} onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <div className={styles.labelRow}>
            <label className="label" htmlFor="password">Password</label>
            <Link href="/forgot-password" className="small">Forgot password?</Link>
          </div>
          <div className={styles.pwWrap}>
            <input id="password" type={show ? 'text' : 'password'} className="input" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className={styles.reveal} onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
          </div>
        </div>
        <button className="btn btn-primary" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button>
      </form>

      <p className={styles.alt}>
        New to APIverse? <Link href={`/signup${callbackUrl !== '/dashboard' ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : ''}`}>Create an account</Link>
      </p>
    </div>
  )
}

export default function SignInPage() {
  return <Suspense><SignInForm /></Suspense>
}
