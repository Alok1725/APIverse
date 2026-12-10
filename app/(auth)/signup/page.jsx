'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Icon } from '@/components/ui'
import OAuthButtons from '../OAuthButtons'
import styles from '../auth.module.css'

const RULES = [
  ['8+ characters', (p) => p.length >= 8],
  ['a letter', (p) => /[a-z]/i.test(p)],
  ['a number', (p) => /\d/.test(p)],
]

function SignUpForm() {
  const router = useRouter()
  const params = useSearchParams()
  const raw = params.get('callbackUrl')
  const callbackUrl = raw && raw.startsWith('/') && !raw.startsWith('//') ? raw : '/dashboard'
  const [form, setForm] = useState({ name: '', email: '', password: '' })
  const [show, setShow] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const passwordOk = RULES.every(([, test]) => test(form.password))

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!passwordOk) return setError('Use at least 8 characters with a letter and a number.')
    setLoading(true)
    try {
      const reg = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const data = await reg.json().catch(() => ({}))
      if (!reg.ok) {
        setError(reg.status === 409 ? 'An account with this email already exists. Sign in instead.' : data.error || 'Could not create the account.')
        return
      }
      const res = await signIn('credentials', { email: form.email, password: form.password, redirect: false })
      if (res?.error) {
        router.push('/signin')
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
      <h1 className={styles.title}>Create your account</h1>
      <p className={styles.sub}>Free. Save APIs, get downtime and breaking-change alerts, and keep your pipelines.</p>

      <OAuthButtons callbackUrl={callbackUrl} />

      {error && (
        <div className={`notice notice-bad ${styles.error}`} role="alert">
          {error} {error.includes('already exists') && <Link href="/signin" className="link">Sign in</Link>}
        </div>
      )}

      <form className={styles.form} onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="name">Name</label>
          <input id="name" className="input" autoComplete="name" required maxLength={80} value={form.name} onChange={set('name')} />
        </div>
        <div className="field">
          <label className="label" htmlFor="email">Email</label>
          <input id="email" type="email" className="input" autoComplete="email" required value={form.email} onChange={set('email')} />
        </div>
        <div className="field">
          <label className="label" htmlFor="password">Password</label>
          <div className={styles.pwWrap}>
            <input id="password" type={show ? 'text' : 'password'} className="input" autoComplete="new-password" required value={form.password} onChange={set('password')} aria-describedby="pw-rules" />
            <button type="button" className={styles.reveal} onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
          </div>
          <div className={styles.rules} id="pw-rules">
            {RULES.map(([label, test]) => {
              const met = test(form.password)
              return (
                <span key={label} className={met ? styles.met : ''}>
                  <Icon name={met ? 'check' : 'x'} size={12} /> {label}
                </span>
              )
            })}
          </div>
        </div>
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
