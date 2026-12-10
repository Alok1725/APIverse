'use client'

import { Suspense, useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Icon } from '@/components/ui'
import styles from './playground.module.css'

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

const EXAMPLES = [
  {
    label: 'List posts',
    method: 'GET',
    url: 'https://jsonplaceholder.typicode.com/posts?_limit=5',
    headers: [{ key: 'Accept', value: 'application/json' }],
    body: '',
  },
  {
    label: 'Create a post',
    method: 'POST',
    url: 'https://jsonplaceholder.typicode.com/posts',
    headers: [{ key: 'Content-Type', value: 'application/json' }],
    body: JSON.stringify({ title: 'Hello', body: 'Sent from the APIverse playground', userId: 1 }, null, 2),
  },
  {
    label: 'GitHub user',
    method: 'GET',
    url: 'https://api.github.com/users/vercel',
    headers: [{ key: 'Accept', value: 'application/vnd.github+json' }],
    body: '',
  },
  {
    label: 'Current weather',
    method: 'GET',
    url: 'https://api.open-meteo.com/v1/forecast?latitude=51.5&longitude=-0.12&current=temperature_2m,wind_speed_10m',
    headers: [],
    body: '',
  },
]

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * JSON syntax colouring. The text is HTML-escaped first, so a response body can
 * never inject markup into the page; only our own <span> tags are added.
 */
function highlight(text) {
  const safe = escapeHtml(text)
  return safe.replace(
    /("(\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
    (m) => {
      let cls = styles.jNum
      if (m.startsWith('"')) cls = m.trimEnd().endsWith(':') ? styles.jKey : styles.jStr
      else if (m === 'true' || m === 'false') cls = styles.jBool
      else if (m === 'null') cls = styles.jNull
      return `<span class="${cls}">${m}</span>`
    },
  )
}

function statusTone(code) {
  if (code >= 200 && code < 300) return 'badge-ok'
  if (code >= 300 && code < 400) return 'badge-info'
  if (code >= 400 && code < 500) return 'badge-warn'
  return 'badge-bad'
}

function KeyValues({ rows, onChange }) {
  const update = (i, field, v) => onChange(rows.map((r, idx) => (idx === i ? { ...r, [field]: v } : r)))
  return (
    <div className={styles.kv}>
      {rows.map((r, i) => (
        <div key={i} className={styles.kvRow}>
          <input className="input" placeholder="Header" value={r.key} onChange={(e) => update(i, 'key', e.target.value)} aria-label={`Header ${i + 1} name`} />
          <input className="input" placeholder="Value" value={r.value} onChange={(e) => update(i, 'value', e.target.value)} aria-label={`Header ${i + 1} value`} />
          <button className="btn btn-ghost btn-icon" onClick={() => onChange(rows.filter((_, idx) => idx !== i))} aria-label={`Remove header ${i + 1}`}>
            <Icon name="x" size={15} />
          </button>
        </div>
      ))}
      <button className="btn btn-ghost btn-sm" onClick={() => onChange([...rows, { key: '', value: '' }])} style={{ alignSelf: 'flex-start' }}>
        <Icon name="plus" size={14} /> Add header
      </button>
    </div>
  )
}

function Playground() {
  // ?url=…&method=… prefill the request, e.g. from an API's endpoint list
  const params = useSearchParams()
  const initialUrl = params.get('url')
  const initialMethod = params.get('method')?.toUpperCase()
  const [method, setMethod] = useState(METHODS.includes(initialMethod) ? initialMethod : 'GET')
  const [url, setUrl] = useState(initialUrl || EXAMPLES[0].url)
  const [tab, setTab] = useState('headers')
  const [headers, setHeaders] = useState(initialUrl ? [] : EXAMPLES[0].headers)
  const [body, setBody] = useState('')
  const [auth, setAuth] = useState({ type: 'none', value: '' })
  const [loading, setLoading] = useState(false)
  const [res, setRes] = useState(null)
  const [resTab, setResTab] = useState('body')
  const [copied, setCopied] = useState(false)
  const [remaining, setRemaining] = useState(null)

  function applyExample(ex) {
    setMethod(ex.method); setUrl(ex.url); setHeaders(ex.headers); setBody(ex.body)
    setAuth({ type: 'none', value: '' }); setRes(null)
    setTab(ex.body ? 'body' : 'headers')
  }

  const send = useCallback(async (e) => {
    e?.preventDefault()
    if (!url.trim()) return
    setLoading(true)
    const hdrs = {}
    for (const h of headers) if (h.key.trim() && h.value.trim()) hdrs[h.key.trim()] = h.value.trim()
    try {
      const r = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, url: url.trim(), headers: hdrs, body: body.trim() || undefined, auth }),
      })
      const d = await r.json()
      if (d.error && d.status === undefined) setRes({ blocked: d.error })
      else {
        setRes(d)
        setResTab('body')
      }
      if (typeof d.remaining === 'number') setRemaining(d.remaining)
    } catch {
      setRes({ blocked: 'Could not reach the playground proxy. Check your connection.' })
    } finally {
      setLoading(false)
    }
  }, [url, method, headers, body, auth])

  const html = useMemo(() => (res?.body ? highlight(res.body) : ''), [res])
  const headerCount = headers.filter((h) => h.key.trim()).length

  async function copy() {
    await navigator.clipboard.writeText(res?.body || '').catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="page container">
      <header className="page-header">
        <div>
          <h1>Playground</h1>
          <p>Send real HTTP requests to any public API through a server-side proxy. Keys you enter are used for the request only and never stored.</p>
        </div>
        {remaining !== null && <span className="small">{remaining} requests left today</span>}
      </header>

      <div className={styles.examples}>
        <span className="small">Try:</span>
        {EXAMPLES.map((ex) => (
          <button key={ex.label} type="button" className="chip" onClick={() => applyExample(ex)}>{ex.label}</button>
        ))}
      </div>

      <form className={styles.urlBar} onSubmit={send}>
        <label htmlFor="pg-method" className="sr-only">Method</label>
        <select id="pg-method" className={`select ${styles.method}`} value={method} onChange={(e) => setMethod(e.target.value)}>
          {METHODS.map((m) => <option key={m}>{m}</option>)}
        </select>
        <label htmlFor="pg-url" className="sr-only">URL</label>
        <input id="pg-url" className={`input ${styles.url}`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com/v1/resource" spellCheck={false} inputMode="url" />
        <button className="btn btn-primary" disabled={loading || !url.trim()}>
          {loading ? 'Sending…' : <><Icon name="play" size={14} /> Send</>}
        </button>
      </form>

      <div className={styles.grid}>
        <section className="card">
          <div className={`tabs ${styles.tabs}`} role="tablist">
            {[['headers', `Headers${headerCount ? ` (${headerCount})` : ''}`], ['body', 'Body'], ['auth', 'Auth']].map(([k, label]) => (
              <button key={k} role="tab" type="button" aria-selected={tab === k} className="tab" onClick={() => setTab(k)}>{label}</button>
            ))}
          </div>
          <div className={styles.pane}>
            {tab === 'headers' && <KeyValues rows={headers} onChange={setHeaders} />}
            {tab === 'body' && (
              <>
                <label htmlFor="pg-body" className="sr-only">Request body</label>
                <textarea id="pg-body" className={`textarea ${styles.bodyInput}`} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'{\n  "key": "value"\n}'} spellCheck={false} />
                {['GET', 'DELETE'].includes(method) && body.trim() && <p className="hint">A body is ignored for {method} requests by most servers.</p>}
              </>
            )}
            {tab === 'auth' && (
              <div className={styles.kv}>
                <div className="field">
                  <label className="label" htmlFor="pg-auth">Type</label>
                  <select id="pg-auth" className="select" value={auth.type} onChange={(e) => setAuth({ ...auth, type: e.target.value })}>
                    <option value="none">None</option>
                    <option value="bearer">Bearer token</option>
                    <option value="apikey">API key (X-API-Key header)</option>
                    <option value="basic">Basic (user:password)</option>
                  </select>
                </div>
                {auth.type !== 'none' && (
                  <div className="field">
                    <label className="label" htmlFor="pg-auth-value">{auth.type === 'basic' ? 'Credentials' : 'Token'}</label>
                    <input id="pg-auth-value" type="password" autoComplete="off" className="input" value={auth.value} onChange={(e) => setAuth({ ...auth, value: e.target.value })} placeholder={auth.type === 'basic' ? 'user:password' : 'sk_live_…'} />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <section className={`card ${styles.response}`} aria-live="polite">
          {!res && !loading && (
            <div className={styles.placeholder}>
              <Icon name="activity" size={20} />
              <p className="small">Send a request to see the response here.</p>
            </div>
          )}
          {loading && <div className={styles.placeholder}><p className="small">Waiting for response…</p></div>}
          {res?.blocked && !loading && <div className={styles.pane}><div className="notice notice-bad">{res.blocked}</div></div>}
          {res && !res.blocked && !loading && (
            <>
              <div className={styles.resHead}>
                <span className={`badge ${statusTone(res.status)}`}>{res.status} {res.statusText}</span>
                <span className="small tabular">{res.time} ms</span>
                <span className="small tabular">{res.size}</span>
                <div className={styles.resTabs}>
                  {['body', 'headers'].map((k) => (
                    <button key={k} type="button" aria-pressed={resTab === k} className="chip" onClick={() => setResTab(k)}>
                      {k === 'body' ? 'Body' : `Headers (${Object.keys(res.headers || {}).length})`}
                    </button>
                  ))}
                  <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={copy} aria-label="Copy response body">
                    <Icon name={copied ? 'check' : 'copy'} size={14} />
                  </button>
                </div>
              </div>
              {resTab === 'body' ? (
                <pre className={styles.out} dangerouslySetInnerHTML={{ __html: html || '<span>(empty body)</span>' }} />
              ) : (
                <table className={`table ${styles.hdrTable}`}>
                  <tbody>
                    {Object.entries(res.headers || {}).map(([k, v]) => (
                      <tr key={k}><td className={styles.hdrKey}>{k}</td><td className={styles.hdrVal}>{v}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

export default function PlaygroundPage() {
  return <Suspense><Playground /></Suspense>
}
