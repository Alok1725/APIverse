import { describe, it, expect, vi, afterEach } from 'vitest'
import { AIGateway } from '../../lib/ai/gateway.js'
import { UsageTracker } from '../../lib/ai/tracker.js'

/** A scripted stand-in for a real provider: no network, no quota. */
function fake(name, { available = true, text, error, embedding } = {}) {
  return {
    name,
    calls: 0,
    isAvailable: async () => available,
    generateText: vi.fn(async () => {
      if (error) throw typeof error === 'function' ? error() : error
      return text ?? `${name} answer`
    }),
    generateEmbedding: vi.fn(async () => embedding ?? []),
  }
}
const rateLimited = () => Object.assign(new Error('quota'), { code: 'RATE_LIMIT' })
const unsupported = () => Object.assign(new Error('nope'), { code: 'UNSUPPORTED' })

function gatewayWith(providers) {
  const gw = new AIGateway()
  gw.providers = {
    gemini: fake('gemini', { available: false }),
    groq: fake('groq', { available: false }),
    mistral: fake('mistral', { available: false }),
    gemma: fake('gemma', { available: false }),
    ollama: fake('ollama', { available: false }),
    mock: fake('mock', { text: 'mock answer' }),
    ...providers,
  }
  gw._tracker = new UsageTracker(null)
  return gw
}

describe('AI gateway fallback chain', () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {})

  it('uses the first available provider (Gemini)', async () => {
    const gw = gatewayWith({ gemini: fake('gemini'), groq: fake('groq') })
    expect(await gw.generateText('hi')).toEqual({ result: 'gemini answer', provider: 'gemini' })
    expect(gw.providers.groq.generateText).not.toHaveBeenCalled()
  })

  it('skips providers without a key', async () => {
    const gw = gatewayWith({ groq: fake('groq') })
    expect((await gw.generateText('hi')).provider).toBe('groq')
  })

  it('falls through to the next provider when one errors', async () => {
    quiet()
    const gw = gatewayWith({ gemini: fake('gemini', { error: new Error('500') }), groq: fake('groq') })
    expect((await gw.generateText('hi')).provider).toBe('groq')
  })

  it('keeps the order Gemini → Groq → Mistral → Gemma → Ollama → mock', async () => {
    quiet()
    const boom = () => new Error('down')
    const gw = gatewayWith({
      gemini: fake('gemini', { error: boom }),
      groq: fake('groq', { error: boom }),
      mistral: fake('mistral', { error: boom }),
      gemma: fake('gemma', { error: boom }),
      ollama: fake('ollama'),
    })
    expect((await gw.generateText('hi')).provider).toBe('ollama')
    for (const n of ['gemini', 'groq', 'mistral', 'gemma']) expect(gw.providers[n].generateText).toHaveBeenCalledTimes(1)
  })

  it('pauses a rate-limited provider for 5 minutes, then tries it again', async () => {
    quiet()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-01T10:00:00Z'))
    let limited = true
    const gemini = fake('gemini', { error: () => (limited ? rateLimited() : null) })
    gemini.generateText = vi.fn(async () => { if (limited) throw rateLimited(); return 'gemini answer' })
    const gw = gatewayWith({ gemini, groq: fake('groq') })

    expect((await gw.generateText('1')).provider).toBe('groq')
    expect(gemini.generateText).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date('2026-06-01T10:04:00Z'))
    expect((await gw.generateText('2')).provider).toBe('groq')
    expect(gemini.generateText).toHaveBeenCalledTimes(1) // still paused, not even asked

    limited = false
    vi.setSystemTime(new Date('2026-06-01T10:05:01Z'))
    expect((await gw.generateText('3')).provider).toBe('gemini')
  })

  it('moves on silently when a provider does not support the operation', async () => {
    const warn = quiet()
    const gw = gatewayWith({ gemini: fake('gemini', { error: unsupported }), groq: fake('groq') })
    expect((await gw.generateText('hi')).provider).toBe('groq')
    expect(warn).not.toHaveBeenCalled()
  })

  it('answers from the mock provider when no real provider is configured', async () => {
    const gw = gatewayWith({})
    expect(await gw.generateText('hi')).toEqual({ result: 'mock answer', provider: 'mock' })
  })

  it('throws the last error when every provider fails, mock included', async () => {
    quiet()
    const gw = gatewayWith({ groq: fake('groq', { error: new Error('groq down') }), mock: fake('mock', { error: new Error('mock down') }) })
    await expect(gw.generateText('hi')).rejects.toThrow('mock down')
  })

  it('embeddings: Gemini when it returns a vector, otherwise the mock', async () => {
    const gw = gatewayWith({ gemini: fake('gemini', { embedding: [0.1, 0.2] }) })
    expect(await gw.generateEmbedding('x')).toEqual({ result: [0.1, 0.2], provider: 'gemini' })

    const gw2 = gatewayWith({ gemini: fake('gemini', { embedding: [] }), mock: fake('mock', { embedding: [9] }) })
    expect(await gw2.generateEmbedding('x')).toEqual({ result: [9], provider: 'mock' })
  })
})
