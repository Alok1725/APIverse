import { describe, it, expect, vi, afterEach } from 'vitest'
import { endpointsFromSpec } from '../../lib/openapi.js'

const serve = (spec, { status = 200, headers = {} } = {}) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(spec), { status, headers }))

describe('endpointsFromSpec', () => {
  afterEach(() => vi.restoreAllMocks())

  it('reads an OpenAPI 3 spec, filling server variables with their defaults', async () => {
    serve({
      openapi: '3.0.0',
      servers: [{ url: 'https://{region}.api.example.com/v2/', variables: { region: { default: 'eu' } } }],
      security: [{ key: [] }],
      paths: {
        '/users/{id}': {
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }],
          get: {
            operationId: 'getUser',
            summary: 'Get <b>one</b> user',
            parameters: [{ name: 'X-Trace', in: 'header' }, { name: 'expand', in: 'query', description: 'Related data' }],
          },
          delete: { summary: 'Delete a user', security: [] },
        },
      },
    })
    const { baseUrl, endpoints, total } = await endpointsFromSpec('https://x.test/openapi.json')
    expect(baseUrl).toBe('https://eu.api.example.com/v2')
    expect(total).toBe(2)
    expect(endpoints[0]).toEqual({
      method: 'GET',
      path: '/users/{id}',
      name: 'getUser',
      description: 'Get one user',
      parameters: [
        { name: 'id', in: 'path', type: 'integer', required: true, description: '' },
        { name: 'expand', in: 'query', type: 'string', required: false, description: 'Related data' },
      ],
      requiresAuth: true,
    })
    // security: [] on the operation overrides the global requirement
    expect(endpoints[1]).toMatchObject({ method: 'DELETE', requiresAuth: false })
  })

  it('reads a Swagger 2 spec (host, basePath, schemes)', async () => {
    serve({ swagger: '2.0', host: 'petstore.example.com', basePath: '/v1', schemes: ['http', 'https'], paths: { '/pets': { post: { summary: 'Add a pet' } } } })
    const { baseUrl, endpoints } = await endpointsFromSpec('https://x.test/swagger.json')
    expect(baseUrl).toBe('https://petstore.example.com/v1')
    expect(endpoints).toMatchObject([{ method: 'POST', path: '/pets', name: null, requiresAuth: false }])
  })

  it('lists at most 50 endpoints but counts them all', async () => {
    const paths = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`/r${i}`, { get: {} }]))
    serve({ openapi: '3.0.0', paths })
    const { endpoints, total } = await endpointsFromSpec('https://x.test/big.json')
    expect(endpoints).toHaveLength(50)
    expect(total).toBe(60)
  })

  it('handles a spec with no paths or servers', async () => {
    serve({ openapi: '3.0.0' })
    expect(await endpointsFromSpec('https://x.test/empty.json')).toEqual({ baseUrl: null, endpoints: [], total: 0 })
  })

  it('throws on an HTTP error', async () => {
    serve({}, { status: 404 })
    await expect(endpointsFromSpec('https://x.test/missing.json')).rejects.toThrow('spec HTTP 404')
  })

  it('refuses a spec larger than 25 MB', async () => {
    serve({}, { headers: { 'content-length': String(26 * 1024 * 1024) } })
    await expect(endpointsFromSpec('https://x.test/huge.json')).rejects.toThrow('spec too large')
  })
})
