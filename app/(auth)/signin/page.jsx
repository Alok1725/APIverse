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

function SignInForm() {
  const router = useRouter()
  const params = useSearchParams()
  const callbackUrl = safeCallback(params.get('callbackUrl'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(params.get('error') ? 'Sign-in failed. Please try again.' : '')

  async function submit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await signIn('credentials', { email, password, redirect: false })
      if (res?.error) {
        setError('Email or password is incorrect. If you signed up with GitHub or Google, use that button instead.')
      } else {
        router.push(callbackUrl)
        router.refresh()
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Sign in</h1>
      <p className={styles.sub}>Track APIs, get alerts and save pipelines.</p>

      <OAuthButtons callbackUrl={callbackUrl} />

      {error && <div className={`notice notice-bad ${styles.error}`} role="alert">{error}</div>}

      <form className={styles.form} onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label className="label" htmlFor="password">Password</label>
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
