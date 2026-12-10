'use client'

import { Suspense, useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import styles from '../../auth.module.css'

const safeCallback = (url) => (url && url.startsWith('/') && !url.startsWith('//') ? url : '/dashboard')

/** Second step of sign-in when two-factor sign-in is on. */
function VerifyForm() {
  const router = useRouter()
  const params = useSearchParams()
  const callbackUrl = safeCallback(params.get('callbackUrl'))
  const { update } = useSession()
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const next = await update({ mfaCode: code.trim() })
      if (next?.user) {
        router.push(callbackUrl)
        router.refresh()
      } else {
        setError(recovery
          ? 'That recovery code didn’t work. Each code works once.'
          : 'That code didn’t match. Use the newest code in your authenticator app; after 10 tries, wait 15 minutes.')
        setCode('')
      }
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Two-factor sign-in</h1>
      <p className={styles.sub}>
        {recovery ? 'Enter one of the recovery codes you saved when you turned on two-factor sign-in.' : 'Enter the 6-digit code from your authenticator app.'}
      </p>
      {error && <div className={`notice notice-bad ${styles.error}`} role="alert">{error}</div>}
      <form className={styles.form} onSubmit={submit}>
        <div className="field">
          <label className="label" htmlFor="code">{recovery ? 'Recovery code' : 'Code'}</label>
          <input id="code" className="input" required autoFocus autoComplete="one-time-code"
            inputMode={recovery ? 'text' : 'numeric'} pattern={recovery ? undefined : '[0-9 ]{6,7}'} maxLength={recovery ? 11 : 7}
            placeholder={recovery ? 'xxxxx-xxxxx' : '123456'} value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
        <button className="btn btn-primary" disabled={loading}>{loading ? 'Checking…' : 'Continue'}</button>
      </form>
      <p className={styles.alt}>
        <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => { setRecovery(!recovery); setCode(''); setError('') }}>
          {recovery ? 'Use the authenticator app instead' : 'Lost your phone? Use a recovery code'}
        </button>
        {' · '}
        <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={() => signOut({ callbackUrl: '/signin' })}>Cancel</button>
      </p>
    </div>
  )
}

export default function VerifyPage() {
  return <Suspense><VerifyForm /></Suspense>
}
