'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

function Unsubscribe() {
  const t = useSearchParams().get('t') || ''
  const [state, setState] = useState({ status: 'idle', who: null, error: null })

  async function confirm() {
    setState({ status: 'busy' })
    const res = await fetch('/api/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t }) })
    const d = await res.json().catch(() => ({}))
    setState(res.ok ? { status: 'done', who: d.who } : { status: 'error', error: d.error || 'Something went wrong' })
  }

  return (
    <div className="page">
      <div className="container" style={{ maxWidth: 520 }}>
        <div className="card" style={{ padding: 28 }}>
          {state.status === 'done' ? (
            <>
              <h1 style={{ fontSize: 22, marginBottom: 8 }}>You are unsubscribed</h1>
              <p className="muted">
                {state.who === 'user'
                  ? 'APIverse will not email you any more. You can turn the morning summary back on from your dashboard.'
                  : 'Radar emails to this address have stopped.'}
              </p>
              <Link href={state.who === 'user' ? '/dashboard' : '/radar'} className="btn btn-secondary btn-sm" style={{ marginTop: 16 }}>
                {state.who === 'user' ? 'Alert settings' : 'Back to Radar'}
              </Link>
            </>
          ) : (
            <>
              <h1 style={{ fontSize: 22, marginBottom: 8 }}>Stop APIverse emails?</h1>
              <p className="muted">This stops the morning summary and any instant outage emails sent to this address.</p>
              {state.status === 'error' && <div className="notice notice-warn" style={{ marginTop: 12 }}>{state.error}</div>}
              <button className="btn btn-primary" style={{ marginTop: 16 }} onClick={confirm} disabled={!t || state.status === 'busy'}>
                {state.status === 'busy' ? 'Unsubscribing…' : 'Unsubscribe'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function UnsubscribePage() {
  return <Suspense><Unsubscribe /></Suspense>
}
