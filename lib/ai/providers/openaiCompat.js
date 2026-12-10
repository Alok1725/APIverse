/**
 * Any OpenAI-compatible chat API as an extra fallback provider. Reuses the
 * prompts of GroqProvider (documentation, search ranking, …) and only swaps
 * the transport. Configured instances (see gateway.js):
 *
 *  - gemma:   Google's open Gemma model on the Gemini API's free tier
 *             (same GEMINI_API_KEY, separate quota; slow, so it runs late)
 *  - mistral: Mistral's free "Experiment" plan (MISTRAL_API_KEY). Note that
 *             Mistral may use free-plan requests to train its models.
 */
import { GroqProvider, retryable } from './groq.js'

// Some open models wrap their reasoning in <thought> / <think> tags
const stripThinking = (s) => String(s || '').replace(/<(thought|think)>[\s\S]*?<\/\1>/gi, '').replace(/^\s*<(thought|think)>[\s\S]*$/i, '').trim()

export class OpenAICompatProvider extends GroqProvider {
  constructor({ name, baseUrl, apiKey, models, timeoutMs = 60_000 }) {
    super()
    this.name = name
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.apiKey = apiKey
    this.models = models
    this.timeoutMs = timeoutMs
  }

  async isAvailable() {
    return !!this.apiKey && this.models.length > 0
  }

  async generateText(prompt, options = {}) {
    if (!this.apiKey) throw new Error(`${this.name} API key not configured`)
    const messages = [
      { role: 'system', content: options.systemPrompt || 'You are a helpful AI assistant specialized in API documentation, analysis, and development tooling.' },
      { role: 'user', content: prompt },
    ]
    let last
    for (const model of this.models) {
      try {
        const res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          signal: AbortSignal.timeout(this.timeoutMs),
          headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model,
            messages,
            // room for models that think before answering
            max_tokens: Math.max(1024, (options.maxTokens || 2048) + 1024),
            temperature: options.temperature ?? 0.7,
          }),
        })
        if (!res.ok) throw Object.assign(new Error(`${this.name} ${model} HTTP ${res.status}`), { status: res.status })
        const data = await res.json()
        const text = stripThinking(data.choices?.[0]?.message?.content)
        if (!text) throw Object.assign(new Error(`${this.name} ${model} returned nothing`), { code: 'EMPTY' })
        return text
      } catch (err) {
        last = err
        if (!(retryable(err) || err.name === 'TimeoutError')) throw err
      }
    }
    throw Object.assign(new Error(`${this.name}: all models unavailable (${last?.message})`), { code: 'RATE_LIMIT', provider: this.name })
  }
}
