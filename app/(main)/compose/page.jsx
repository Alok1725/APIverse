'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Reorder, useDragControls } from 'framer-motion'
import { ApiLogo, Icon, EmptyState, Skeleton } from '@/components/ui'
import { buildCode, envVarFor } from '@/lib/composeCode'
import { timeAgo } from '@/lib/format'
import styles from './compose.module.css'

const EXAMPLES = [
  'Charge a customer with Stripe, then email them a receipt',
  'Transcribe an uploaded audio file and summarise it with an LLM',
  'When a user signs up, add them to the CRM and send a welcome SMS',
  'Upload an image, generate alt text, and store both in a database',
]

function Step({ step, index, onRemove }) {
  const controls = useDragControls()
  return (
    <Reorder.Item value={step} dragListener={false} dragControls={controls} className={styles.step}>
      <button
        type="button"
        className={styles.grip}
        onPointerDown={(e) => controls.start(e)}
        aria-label={`Drag to reorder step ${index + 1}`}
      >
        <Icon name="grip" size={16} />
      </button>
      <span className={styles.stepNum}>{index + 1}</span>
      <ApiLogo domain={step.domain} name={step.api} size={32} />
      <div className={styles.stepBody}>
        <div className={styles.stepHead}>
          <span className={styles.stepAction}>{step.action}</span>
          <Link href={`/discover/${step.slug}`} className={styles.stepApi}>{step.api}</Link>
        </div>
        <code className={styles.endpoint}><b>{step.method}</b> {step.path}</code>
        {step.why && <p className={styles.why}>{step.why}</p>}
      </div>
      <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onRemove} aria-label={`Remove step ${index + 1}`}>
        <Icon name="x" size={15} />
      </button>
    </Reorder.Item>
  )
}

function CodePanel({ code, envs }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(code).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className={`card ${styles.codeCard}`}>
      <div className="card-header">
        <span className="card-title">pipeline.mjs</span>
        <button className="btn btn-secondary btn-sm" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={14} /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className={styles.code}><code>{code}</code></pre>
      <div className={styles.codeFoot}>
        <span className="small">Needs Node 18+ and</span>
        {envs.map((e) => <code key={e} className={styles.env}>{e}</code>)}
      </div>
    </div>
  )
}

function Saved({ items, loading, onOpen, onDelete, activeId }) {
  if (loading) return <div className="card card-pad"><Skeleton h={16} /><Skeleton h={16} style={{ marginTop: 10 }} /></div>
  if (!items.length) {
    return <EmptyState title="No saved pipelines yet">Generate one above and save it to find it here and on your dashboard.</EmptyState>
  }
  return (
    <div className="card">
      {items.map((c) => {
        const steps = c.workflow?.steps || []
        return (
          <div key={c.id} className={`${styles.savedRow} ${activeId === c.id ? styles.savedActive : ''}`}>
            <button className={styles.savedMain} onClick={() => onOpen(c)}>
              <span className={styles.savedName}>{c.name}</span>
              <span className="small">{steps.length} step{steps.length === 1 ? '' : 's'} · updated {timeAgo(c.updatedAt)}</span>
            </button>
            <div className={styles.savedLogos} aria-hidden>
              {steps.slice(0, 5).map((s, i) => <ApiLogo key={i} domain={s.domain} name={s.api} size={22} />)}
            </div>
            <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onDelete(c)} aria-label={`Delete ${c.name}`}>
              <Icon name="trash" size={15} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export default function ComposePage() {
  const [prompt, setPrompt] = useState('')
  const [name, setName] = useState('')
  const [steps, setSteps] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [state, setState] = useState({ status: 'idle', msg: '' })
  const [saveState, setSaveState] = useState({ status: 'idle', msg: '' })
  const [saved, setSaved] = useState({ loading: true, items: [], signedIn: true })

  const loadSaved = useCallback(() => {
    return fetch('/api/compositions')
      .then((r) => r.json())
      .catch(() => ({ compositions: [] }))
      .then((d) => setSaved({ loading: false, items: d.compositions || [], signedIn: d.signedIn !== false }))
  }, [])
  useEffect(() => { loadSaved() }, [loadSaved])

  const code = useMemo(() => (steps.length ? buildCode(name || 'Pipeline', steps) : ''), [name, steps])
  const envs = useMemo(() => [...new Set(steps.map((s) => envVarFor(s.slug)))], [steps])

  async function generate(e) {
    e?.preventDefault()
    if (prompt.trim().length < 8) return setState({ status: 'error', msg: 'Describe the workflow in a sentence or two.' })
    setState({ status: 'loading', msg: '' })
    setSaveState({ status: 'idle', msg: '' })
    const res = await fetch('/api/compose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: prompt }),
    }).catch(() => null)
    const d = await res?.json().catch(() => ({})) || {}
    if (!res?.ok) return setState({ status: 'error', msg: d.error || 'Generation failed. Please try again.' })
    setSteps(d.steps)
    setName(d.name)
    setActiveId(null)
    setState({ status: 'done', msg: typeof d.remaining === 'number' ? `${d.remaining} generations left today` : '' })
  }

  async function save() {
    if (!name.trim()) return setSaveState({ status: 'error', msg: 'Give the pipeline a name.' })
    setSaveState({ status: 'saving', msg: '' })
    const res = await fetch('/api/compositions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: activeId, name, prompt, steps }),
    })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) return setSaveState({ status: 'error', msg: d.error || 'Could not save.' })
    setActiveId(d.composition.id)
    setSaveState({ status: 'done', msg: 'Saved' })
    loadSaved()
  }

  function open(c) {
    setSteps((c.workflow?.steps || []).map((s, i) => ({ ...s, id: `${c.id}-${i}` })))
    setName(c.name)
    setPrompt(c.prompt || '')
    setActiveId(c.id)
    setState({ status: 'done', msg: '' })
    setSaveState({ status: 'idle', msg: '' })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function remove(c) {
    if (!window.confirm(`Delete “${c.name}”?`)) return
    await fetch(`/api/compositions?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' })
    if (activeId === c.id) setActiveId(null)
    loadSaved()
  }

  function reset() {
    setSteps([]); setName(''); setActiveId(null); setPrompt('')
    setState({ status: 'idle', msg: '' }); setSaveState({ status: 'idle', msg: '' })
  }

  const loading = state.status === 'loading'

  return (
    <div className="page container">
      <header className="page-header">
        <div>
          <h1>Compose</h1>
          <p>Describe a workflow in plain words. Compose picks APIs from the catalog, lays out the calls in order, and writes a script you can start from.</p>
        </div>
        {steps.length > 0 && <button className="btn btn-secondary" onClick={reset}><Icon name="plus" size={15} /> New pipeline</button>}
      </header>

      <form className={`card ${styles.promptCard}`} onSubmit={generate}>
        <label htmlFor="compose-prompt" className="sr-only">Describe your workflow</label>
        <textarea
          id="compose-prompt"
          className={styles.prompt}
          rows={3}
          maxLength={1000}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate(e) }}
          placeholder="e.g. When an order is paid, generate an invoice PDF, store it, and email it to the customer"
        />
        <div className={styles.promptFoot}>
          <div className={styles.examples}>
            {EXAMPLES.map((ex) => (
              <button type="button" key={ex} className="chip" onClick={() => setPrompt(ex)}>{ex}</button>
            ))}
          </div>
          <button className="btn btn-primary" disabled={loading}>
            {loading ? 'Generating…' : <><Icon name="spark" size={15} /> Generate</>}
          </button>
        </div>
      </form>
      {state.status === 'error' && <div className="notice notice-bad" style={{ marginTop: 12 }}>{state.msg}</div>}

      {loading && (
        <div className={styles.result}>
          <div className="card card-pad">{[0, 1, 2].map((i) => <Skeleton key={i} h={56} style={{ marginBottom: 10 }} />)}</div>
          <div className="card card-pad"><Skeleton h={260} /></div>
        </div>
      )}

      {!loading && steps.length > 0 && (
        <div className={styles.result}>
          <section>
            <div className={styles.nameRow}>
              <label htmlFor="pipeline-name" className="sr-only">Pipeline name</label>
              <input id="pipeline-name" className={`input ${styles.nameInput}`} value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setSaveState({ status: 'idle', msg: '' }) }} />
              {saved.signedIn ? (
                <button className="btn btn-primary" onClick={save} disabled={saveState.status === 'saving'}>
                  <Icon name={saveState.status === 'done' ? 'check' : 'bookmark'} size={15} />
                  {saveState.status === 'saving' ? 'Saving…' : saveState.status === 'done' ? 'Saved' : activeId ? 'Save changes' : 'Save'}
                </button>
              ) : (
                <Link className="btn btn-secondary" href="/signin?callbackUrl=/compose">Sign in to save</Link>
              )}
            </div>
            {saveState.status === 'error' && <p className="error-text" style={{ marginBottom: 10 }}>{saveState.msg}</p>}
            <Reorder.Group axis="y" values={steps} onReorder={(v) => { setSteps(v); setSaveState({ status: 'idle', msg: '' }) }} className={`card ${styles.steps}`}>
              {steps.map((s, i) => (
                <Step key={s.id} step={s} index={i} onRemove={() => { setSteps(steps.filter((x) => x.id !== s.id)); setSaveState({ status: 'idle', msg: '' }) }} />
              ))}
            </Reorder.Group>
            <p className="small" style={{ marginTop: 10 }}>
              Drag steps to reorder. Endpoints come from the model and the catalog’s base URLs, so check each one against the provider’s docs.
              {state.msg && <> {state.msg}.</>}
            </p>
          </section>
          <CodePanel code={code} envs={envs} />
        </div>
      )}

      {!loading && steps.length === 0 && state.status !== 'error' && (
        <div className={styles.how}>
          {[
            ['1', 'Describe', 'Say what should happen, step by step or as one sentence.'],
            ['2', 'Review', 'Each step is mapped to an API in the catalog with its live status one click away.'],
            ['3', 'Ship', 'Copy the generated Node script, set the keys, and adapt it to your app.'],
          ].map(([n, t, d]) => (
            <div key={n} className={styles.howItem}>
              <span className={styles.howNum}>{n}</span>
              <div><div className={styles.howTitle}>{t}</div><p className="small">{d}</p></div>
            </div>
          ))}
        </div>
      )}

      {saved.signedIn && (
        <section className={styles.savedSection}>
          <h2 className={styles.h2}>Saved pipelines</h2>
          <Saved items={saved.items} loading={saved.loading} onOpen={open} onDelete={remove} activeId={activeId} />
        </section>
      )}
    </div>
  )
}
