'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

function Confirm() {
  const t = useSearchParams().get('t') || ''
  const [state, setState] = useState({ status: 'idle', error: null })

  async function confirm() {
    setState({ status: 'busy' })
    const res = await fetch('/api/alerts/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t }) })
    const d = await res.json().catch(() => ({}))
    setState(res.ok ? { status: 'done' } : { status: 'error', error: d.error || 'Something went wrong' })
  }

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: 520 }}>
        <div className="card" style={{ padding: 28 }}>
          {state.status === 'done' ? (
            <>
              <h1 style={{ fontSize: 22, marginBottom: 8 }}>Radar emails are on</h1>
              <p className="muted">Matching API changes arrive in one email at 9:00 your time, only on days there are any. Every email has an unsubscribe link.</p>
              <Link href="/radar" className="btn btn-secondary btn-sm" style={{ marginTop: 16 }}>Back to Radar</Link>
            </>
          ) : (
            <>
              <h1 style={{ fontSize: 22, marginBottom: 8 }}>Confirm Radar emails?</h1>
              <p className="muted">APIverse will email this address about API changes. If you didn’t ask for this, close this page and nothing will be sent.</p>
              {state.status === 'error' && <div className="notice notice-warn" style={{ marginTop: 12 }}>{state.error}</div>}
              <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={confirm} disabled={!t || state.status === 'busy'}>
                {state.status === 'busy' ? 'Confirming…' : 'Confirm subscription'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function ConfirmPage() {
  return <Suspense><Confirm /></Suspense>
}
