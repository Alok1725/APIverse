'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ApiLogo } from '@/components/ui'
import styles from './typeahead.module.css'

/**
 * API name suggestions for a search input (WAI-ARIA combobox pattern).
 * Spread `inputProps` onto the <input>, render `list` inside a
 * position: relative wrapper. Picking a suggestion opens that API's page;
 * Enter without a highlighted suggestion is left to the form.
 */
export function useTypeahead(value, { onPick } = {}) {
  const router = useRouter()
  const listId = useId()
  const [suggestions, setSuggestions] = useState({ q: '', items: [] })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const timer = useRef(null)

  const q = value.trim()
  const items = q && suggestions.q === q ? suggestions.items : []
  const showList = open && items.length > 0

  useEffect(() => {
    clearTimeout(timer.current)
    if (!q || q.length > 40) return
    timer.current = setTimeout(() => {
      fetch(`/api/suggest?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((d) => { setSuggestions({ q, items: d.suggestions || [] }); setActive(-1) })
        .catch(() => {})
    }, 120)
    return () => clearTimeout(timer.current)
  }, [q])

  function pick(item) {
    setOpen(false)
    setActive(-1)
    onPick?.(item)
    router.push(`/discover/${item.id}`)
  }

  function onKeyDown(e) {
    if (!showList) {
      if (e.key === 'ArrowDown' && items.length) { setOpen(true); setActive(0); e.preventDefault() }
      return
    }
    if (e.key === 'ArrowDown') { setActive((i) => (i + 1) % items.length); e.preventDefault() }
    else if (e.key === 'ArrowUp') { setActive((i) => (i <= 0 ? items.length - 1 : i - 1)); e.preventDefault() }
    else if (e.key === 'Enter') { if (active >= 0) { pick(items[active]); e.preventDefault() } else setOpen(false) }
    else if (e.key === 'Escape') { setOpen(false); setActive(-1) }
  }

  const inputProps = {
    onFocus: () => setOpen(true),
    onBlur: () => setOpen(false),
    onInput: () => setOpen(true),
    onKeyDown,
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': showList,
    'aria-controls': listId,
    'aria-activedescendant': showList && active >= 0 ? `${listId}-${active}` : undefined,
    autoComplete: 'off',
  }

  const list = showList ? (
    <ul id={listId} role="listbox" className={styles.list} aria-label="Suggested APIs">
      {items.map((s, i) => (
        <li
          key={s.id}
          id={`${listId}-${i}`}
          role="option"
          aria-selected={i === active}
          className={styles.item}
          // mousedown, not click: runs before the input's blur closes the list
          onMouseDown={(e) => { e.preventDefault(); pick(s) }}
          onMouseEnter={() => setActive(i)}
        >
          <ApiLogo domain={s.domain} name={s.name} size={22} />
          <span className={styles.name}>{s.name}</span>
          <span className={styles.meta}>{s.category}</span>
        </li>
      ))}
    </ul>
  ) : null

  return { inputProps, list }
}
