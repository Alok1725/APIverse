'use client'

import { useState } from 'react'
import { Icon } from '@/components/ui'
import styles from './auth.module.css'

export const PASSWORD_RULES = [
  ['8+ characters', (p) => p.length >= 8],
  ['a letter', (p) => /[a-z]/i.test(p)],
  ['a number', (p) => /\d/.test(p)],
]
export const passwordOk = (p) => PASSWORD_RULES.every(([, test]) => test(p))

/** New-password input with show/hide and the live rule checklist. */
export default function PasswordField({ id = 'password', label = 'Password', value, onChange }) {
  const [show, setShow] = useState(false)
  return (
    <div className="field">
      <label className="label" htmlFor={id}>{label}</label>
      <div className={styles.pwWrap}>
        <input id={id} type={show ? 'text' : 'password'} className="input" autoComplete="new-password" required maxLength={200}
          value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-rules`} />
        <button type="button" className={styles.reveal} onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
      </div>
      <div className={styles.rules} id={`${id}-rules`}>
        {PASSWORD_RULES.map(([text, test]) => {
          const met = test(value)
          return <span key={text} className={met ? styles.met : ''}><Icon name={met ? 'check' : 'x'} size={12} /> {text}</span>
        })}
      </div>
    </div>
  )
}
