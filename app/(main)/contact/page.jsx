'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Icon } from '@/components/ui'
import styles from './contact.module.css'

const SUBJECTS = ['General', 'Bug report', 'API submission', 'Data correction', 'Partnership']

const FAQ = [
  ['Is APIverse free?', 'Yes. Everything on the site is free to use. It runs on free tiers of its hosting, database and AI providers.'],
  ['How do I get an API added to the catalog?', 'Send a message with the subject “API submission”, including the API’s docs URL and, if it has one, its status page. APIs are added by hand so each one can be monitored properly.'],
  ['A status or release looks wrong. What happened?', 'Statuses come from a direct check of the API plus its official status page, and releases from its official SDK repositories. If something looks off, use “Data correction” and name the API: the source mapping for that API is probably wrong.'],
  ['How often is data refreshed?', 'Health checks run every 15 minutes and release feeds every 6 hours. Each page shows when it was last checked.'],
]

export default function ContactPage() {
  const [form, setForm] = useState({ name: '', email: '', subject: 'General', message: '' })
  const [state, setState] = useState({ status: 'idle', msg: '' })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setState({ status: 'sending', msg: '' })
    const res = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) }).catch(() => null)
    const d = await res?.json().catch(() => ({})) || {}
    if (!res?.ok) return setState({ status: 'error', msg: d.error || 'Could not send the message.' })
    setState({ status: 'sent', msg: '' })
  }

  return (
    <div className="page container">
      <header className="page-header">
        <div>
          <h1>Contact</h1>
          <p>Questions, bug reports, API suggestions or corrections to the data.</p>
        </div>
      </header>

      <div className={styles.grid}>
        <section className="card card-pad">
          {state.status === 'sent' ? (
            <div className={styles.sent}>
              <span className={styles.sentIcon}><Icon name="check" size={18} /></span>
              <h2 className={styles.h2}>Message sent</h2>
              <p className="small">Thanks, {form.name.split(' ')[0] || 'there'}. You’ll get a reply at {form.email}.</p>
              <button className="btn btn-secondary btn-sm" onClick={() => { setForm({ name: '', email: '', subject: 'General', message: '' }); setState({ status: 'idle', msg: '' }) }}>Send another</button>
            </div>
          ) : (
            <form onSubmit={submit}>
              <div className={styles.row}>
                <div className="field">
                  <label className="label" htmlFor="c-name">Name</label>
                  <input id="c-name" className="input" required maxLength={100} autoComplete="name" value={form.name} onChange={set('name')} />
                </div>
                <div className="field">
                  <label className="label" htmlFor="c-email">Email</label>
                  <input id="c-email" type="email" className="input" required maxLength={200} autoComplete="email" value={form.email} onChange={set('email')} />
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="c-subject">Subject</label>
                <select id="c-subject" className="select" value={form.subject} onChange={set('subject')}>
                  {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="c-message">Message</label>
                <textarea id="c-message" className="textarea" rows={6} required maxLength={5000} value={form.message} onChange={set('message')} />
              </div>
              {state.status === 'error' && <p className="error-text" style={{ marginBottom: 12 }}>{state.msg}</p>}
              <button className="btn btn-primary" disabled={state.status === 'sending'}>{state.status === 'sending' ? 'Sending…' : 'Send message'}</button>
            </form>
          )}
        </section>

        <aside className={styles.side}>
          <div className="card">
            <a className={styles.channel} href="mailto:alok170903@gmail.com">
              <Icon name="mail" size={16} />
              <div><div className={styles.channelLabel}>Email</div><div className="small">alok170903@gmail.com</div></div>
            </a>
            <a className={styles.channel} href="https://github.com/Alok1725/APIverse" target="_blank" rel="noreferrer">
              <Icon name="git" size={16} />
              <div><div className={styles.channelLabel}>GitHub</div><div className="small">Alok1725/APIverse · issues welcome</div></div>
            </a>
            <Link className={styles.channel} href="/status">
              <Icon name="activity" size={16} />
              <div><div className={styles.channelLabel}>Something broken?</div><div className="small">Check the status page first</div></div>
            </Link>
          </div>
        </aside>
      </div>

      <section className={styles.faq}>
        <h2 className={styles.h2}>Common questions</h2>
        <div className="card">
          {FAQ.map(([q, a]) => (
            <details key={q} className={styles.qa}>
              <summary>{q}<Icon name="plus" size={15} /></summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  )
}
