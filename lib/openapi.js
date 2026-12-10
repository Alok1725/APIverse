/**
 * Reads endpoints from an API's published OpenAPI / Swagger spec (JSON).
 * Used by the Endpoints tab, so listed endpoints come from the provider's own
 * description instead of an AI guess.
 */

const METHODS = ['get', 'post', 'put', 'patch', 'delete']
const MAX_BYTES = 25 * 1024 * 1024
const MAX_ENDPOINTS = 50

const clip = (s, n) => {
  const t = String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}

function baseUrlOf(spec) {
  if (Array.isArray(spec.servers) && spec.servers[0]?.url) {
    const s = spec.servers[0]
    // Fill server variables with their defaults: https://{region}.example.com
    return s.url.replace(/\{(\w+)\}/g, (_, k) => s.variables?.[k]?.default ?? `{${k}}`).replace(/\/$/, '')
  }
  if (spec.host) {
    const scheme = spec.schemes?.includes('https') ? 'https' : spec.schemes?.[0] || 'https'
    return `${scheme}://${spec.host}${spec.basePath && spec.basePath !== '/' ? spec.basePath : ''}`.replace(/\/$/, '')
  }
  return null
}

export async function endpointsFromSpec(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { accept: 'application/json', 'user-agent': 'APIverse/1.0' } })
  if (!res.ok) throw new Error(`spec HTTP ${res.status}`)
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('spec too large')
  const spec = await res.json()

  const endpoints = []
  let total = 0
  for (const [path, item] of Object.entries(spec.paths || {})) {
    for (const method of METHODS) {
      const op = item?.[method]
      if (!op) continue
      total++
      if (endpoints.length >= MAX_ENDPOINTS) continue
      const params = [...(item.parameters || []), ...(op.parameters || [])]
        .filter((p) => p && p.name && p.in !== 'header')
        .slice(0, 12)
        .map((p) => ({
          name: p.name,
          in: p.in,
          type: p.schema?.type || p.type || 'string',
          required: !!p.required,
          description: clip(p.description, 160),
        }))
      endpoints.push({
        method: method.toUpperCase(),
        path,
        name: op.operationId ? clip(op.operationId, 120) : null,
        description: clip(op.summary || op.description, 220),
        parameters: params,
        requiresAuth: !!(op.security?.length ?? spec.security?.length),
      })
    }
  }
  return { baseUrl: baseUrlOf(spec), endpoints, total }
}
