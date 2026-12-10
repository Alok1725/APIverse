'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ApiLogo, StatusDot, Icon, Skeleton, EmptyState, Pagination } from '@/components/ui'
import { pct, ms, STATUS_LABEL } from '@/lib/format'
import { useTypeahead } from '@/components/search/Typeahead'
import styles from './discover.module.css'

const SORTS = {
  featured: 'Most popular',
  uptime: 'Highest uptime',
  latency: 'Fastest',
  reviews: 'Most reviewed',
  name: 'Name A–Z',
}
const PAGE_SIZE = 24
const TOP_CATEGORIES = 10

function ApiCard({ api }) {
  return (
    <Link href={`/discover/${api.id}`} className={`card ${styles.apiCard}`}>
      <div className={styles.cardTop}>
        <ApiLogo domain={api.domain} name={api.name} size={36} />
        <div className={styles.cardTitle}>
          <h3>{api.name}</h3>
          <span className="tiny subtle">{api.categoryLabel}</span>
        </div>
        {api.monitored && (
          <span className={styles.cardStatus} title={STATUS_LABEL[api.status]}>
            <StatusDot status={api.status} />
          </span>
        )}
      </div>
      <p className={styles.cardDesc}>{api.desc}</p>
      <div className={styles.cardMeta}>
        {api.monitored ? (
          <>
            <span title="30-day uptime"><span className="subtle">Uptime</span> {pct(api.uptime)}</span>
            <span title="Average response time, last 24 h"><span className="subtle">Latency</span> {ms(api.latency)}</span>
          </>
        ) : (
          <span className="subtle">Listed · not monitored</span>
        )}
        {api.rating != null && (
          <span className={styles.rating}><Icon name="star-filled" size={12} /> {api.rating} <span className="subtle">({api.reviewCount})</span></span>
        )}
      </div>
    </Link>
  )
}

/** Search input with type-ahead name suggestions. */
function SearchBox({ value, onChange, onClear, searching }) {
  const { inputProps, list } = useTypeahead(value)
  return (
    <div className={styles.searchWrap}>
      <div className={styles.searchBox}>
        <Icon name="search" size={16} />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type a name, or describe what you need, e.g. “send transactional email”"
          aria-label="Search APIs"
          {...inputProps}
        />
        {searching && <span className={styles.spinner} aria-label="Searching" />}
        {value && !searching && (
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClear} aria-label="Clear search"><Icon name="x" size={14} /></button>
        )}
      </div>
      {list}
    </div>
  )
}

function Discover() {
  const router = useRouter()
  const params = useSearchParams()
  const category = params.get('category') || 'all'
  const sort = SORTS[params.get('sort')] ? params.get('sort') : 'featured'
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1)

  const [query, setQuery] = useState(params.get('q') || '')
  // Each response is stored with the request it answers, so a change shows the loading state
  const [listing, setListing] = useState({ key: null, data: null })
  const [meta, setMeta] = useState(null) // categories and totals, kept between pages
  const [search, setSearch] = useState({ q: '', results: null, provider: null })
  const [error, setError] = useState(false)
  const debounce = useRef(null)
  const topRef = useRef(null)

  // Keep the query in sync with the navbar search (?q=)
  const qParam = params.get('q') || ''
  const [lastParam, setLastParam] = useState(qParam)
  if (qParam !== lastParam) {
    setLastParam(qParam)
    setQuery(qParam)
  }

  const q = query.trim()
  const listKey = `${category}|${sort}|${page}`

  useEffect(() => {
    if (q) return
    const p = new URLSearchParams({ category, sort, page: String(page) })
    fetch(`/api/discover?${p}`)
      .then((r) => r.json())
      .then((d) => {
        setListing({ key: listKey, data: d })
        setMeta({ categories: d.categories || [], catalogTotal: d.catalogTotal, monitored: d.monitored, operational: d.operational })
        setError(!!d.error)
      })
      .catch(() => { setListing({ key: listKey, data: { apis: [], pages: 1, total: 0 } }); setError(true) })
  }, [q, category, sort, page, listKey])

  // Meta (category chips) also loads while a search is shown on first visit
  useEffect(() => {
    if (meta) return
    fetch('/api/discover?size=1').then((r) => r.json())
      .then((d) => setMeta({ categories: d.categories || [], catalogTotal: d.catalogTotal, monitored: d.monitored, operational: d.operational }))
      .catch(() => {})
  }, [meta])

  useEffect(() => {
    clearTimeout(debounce.current)
    if (!q) return
    debounce.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q }) })
        const d = await res.json()
        setSearch({ q, results: d.results || [], provider: d.provider })
      } catch {
        setSearch({ q, results: [], provider: null })
      }
    }, 400)
    return () => clearTimeout(debounce.current)
  }, [q])

  function updateUrl(next) {
    const merged = { q: query, category, sort, page: 1, ...next }
    const p = new URLSearchParams()
    if (merged.q) p.set('q', merged.q)
    if (merged.category && merged.category !== 'all') p.set('category', merged.category)
    if (merged.sort && merged.sort !== 'featured') p.set('sort', merged.sort)
    if (merged.page > 1) p.set('page', String(merged.page))
    router.replace(`/discover${p.toString() ? `?${p}` : ''}`, { scroll: false })
  }

  function goTo(p) {
    updateUrl({ page: p })
    topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Search results: filtered by category and paged in the browser
  const searching = !!q && search.q !== q
  const results = q && search.q ? search.results : null
  const filtered = results ? (category === 'all' ? results : results.filter((a) => a.category === category)) : null
  const resultPages = filtered ? Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)) : 1
  const resultPage = Math.min(page, resultPages)

  const data = listing.key === listKey ? listing.data : null
  const list = q
    ? (filtered ? filtered.slice((resultPage - 1) * PAGE_SIZE, resultPage * PAGE_SIZE) : null)
    : data?.apis ?? null
  const pages = q ? resultPages : data?.pages ?? 1
  const current = q ? resultPage : data?.page ?? page

  const categories = meta?.categories || []
  const top = categories.slice(0, TOP_CATEGORIES)
  const more = categories.slice(TOP_CATEGORIES)
  const inMore = more.some((c) => c.id === category)

  return (
    <div className="page">
      <div className="container">
        <div className="page-header">
          <div>
            <h1>Discover APIs</h1>
            <p>
              {meta?.catalogTotal ? `${meta.catalogTotal.toLocaleString()} APIs` : 'APIs'} across payments, AI, messaging, maps and more, most popular first.
              {meta?.monitored ? ` ${meta.monitored} are health-checked every 15 minutes${meta.operational != null ? `, ${meta.operational} operational right now` : ''}.` : ''}
            </p>
          </div>
        </div>

        <div className={styles.toolbar} ref={topRef} style={{ scrollMarginTop: 80 }}>
          <SearchBox
            value={query}
            onChange={(v) => { setQuery(v); updateUrl({ q: v }) }}
            onClear={() => { setQuery(''); updateUrl({ q: '' }) }}
            searching={searching}
          />
          <select className={`select ${styles.sort}`} value={sort} onChange={(e) => updateUrl({ sort: e.target.value })} disabled={!!q} aria-label="Sort">
            {Object.entries(SORTS).map(([k, label]) => <option key={k} value={k}>{q ? 'Best match' : label}</option>)}
          </select>
        </div>

        <div className={styles.chips} role="group" aria-label="Category">
          <button className="chip" aria-pressed={category === 'all'} onClick={() => updateUrl({ category: 'all' })}>
            All <span className="count">{meta?.catalogTotal?.toLocaleString() ?? ''}</span>
          </button>
          {top.map((c) => (
            <button key={c.id} className="chip" aria-pressed={category === c.id} onClick={() => updateUrl({ category: c.id })}>
              {c.label} <span className="count">{c.count}</span>
            </button>
          ))}
          {more.length > 0 && (
            <select
              className={`select ${styles.moreCats}`}
              value={inMore ? category : ''}
              onChange={(e) => updateUrl({ category: e.target.value || 'all' })}
              aria-label="More categories"
              data-active={inMore || undefined}
            >
              <option value="">More categories…</option>
              {more.map((c) => <option key={c.id} value={c.id}>{c.label} ({c.count})</option>)}
            </select>
          )}
        </div>

        {results && (
          <div className={styles.resultNote}>
            {filtered.length} result{filtered.length === 1 ? '' : 's'} for “{q}”
            <span className="subtle"> · {search.provider ? `ranked by ${search.provider === 'gemini' ? 'Gemini' : search.provider === 'groq' ? 'Groq' : search.provider} semantic search` : 'keyword match'}</span>
          </div>
        )}

        {error && <div className="notice notice-warn" style={{ marginBottom: 16 }}>The catalog database is not reachable right now. Try again in a minute.</div>}

        {!list ? (
          <div className={styles.grid}>
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className={`card ${styles.apiCard}`}>
                <div className={styles.cardTop}><Skeleton w={36} h={36} /><Skeleton w="50%" /></div>
                <Skeleton h={12} style={{ marginTop: 16 }} /><Skeleton w="70%" h={12} style={{ marginTop: 8 }} />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState title="No APIs match" action={<button className="btn btn-secondary btn-sm" onClick={() => { setQuery(''); updateUrl({ q: '', category: 'all' }) }}>Clear filters</button>}>
            Try fewer words, or describe the job you need done instead of a product name.
          </EmptyState>
        ) : (
          <>
            <div className={styles.grid}>
              {list.map((api) => <ApiCard key={api.id} api={api} />)}
            </div>
            <Pagination page={current} pages={pages} onChange={goTo} label="Catalog pages" />
          </>
        )}
      </div>
    </div>
  )
}

export default function DiscoverPage() {
  return <Suspense><Discover /></Suspense>
}
