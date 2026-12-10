/**
 * Groq AI Provider (groq-sdk). Free-tier quotas are per model, so requests
 * walk a list of models (GROQ_MODELS, comma-separated) and move to the next
 * one when a model is rate-limited, overloaded or returns nothing.
 * Groq has no embeddings on the free tier.
 */

import Groq from 'groq-sdk'

const MODELS = (process.env.GROQ_MODELS || process.env.GROQ_MODEL || 'openai/gpt-oss-20b,openai/gpt-oss-120b,qwen/qwen3.8-27b')
  .split(',').map((m) => m.trim()).filter(Boolean)

/** Errors worth retrying on another model: quota, overload, server error, empty answer. */
export const retryable = (err) => err.status === 429 || err.status >= 500 || err.code === 'EMPTY'

export class GroqProvider {
  constructor() {
    this.name = 'groq'
    this.apiKey = process.env.GROQ_API_KEY
    this._client = null
  }

  _getClient() {
    if (!this._client && this.apiKey) {
      this._client = new Groq({ apiKey: this.apiKey })
    }
    return this._client
  }

  // No network ping: a ping costs a request from the daily quota. Failures are
  // handled when a real request is made (the gateway then pauses this provider).
  async isAvailable() {
    return !!this.apiKey
  }

  async generateText(prompt, options = {}) {
    const client = this._getClient()
    if (!client) throw new Error('Groq API key not configured')

    const messages = [
      {
        role: 'system',
        content: options.systemPrompt ||
          'You are a helpful AI assistant specialized in API documentation, analysis, and development tooling.',
      },
      { role: 'user', content: prompt },
    ]

    const call = async (model) => {
      // Reasoning models spend tokens thinking before they answer: keep it short
      // and leave room for it, or short requests come back empty.
      const reasoning = /gpt-oss|deepseek-r1/i.test(model)
      const qwen = /qwen3/i.test(model) // supports turning reasoning off
      const maxTokens = options.maxTokens || 2048
      const completion = await client.chat.completions.create({
        model,
        messages,
        max_tokens: reasoning ? Math.max(1024, maxTokens + 768) : maxTokens,
        temperature: options.temperature ?? 0.7,
        top_p: options.topP ?? 0.95,
        ...(reasoning ? { reasoning_effort: 'low' } : qwen ? { reasoning_effort: 'none' } : {}),
        stream: false,
      })
      const text = completion.choices[0]?.message?.content?.trim()
      if (!text) throw Object.assign(new Error(`Groq ${model} returned an empty completion`), { code: 'EMPTY' })
      return text
    }

    const models = options.model ? [options.model] : MODELS
    let last
    for (const model of models) {
      try {
        return await call(model)
      } catch (err) {
        last = err
        if (!retryable(err)) throw err
      }
    }
    throw Object.assign(new Error(`Groq: all models unavailable (${last?.message})`), { code: 'RATE_LIMIT', provider: 'groq' })
  }

  /**
   * Groq does not support embeddings on the free tier.
   * Returns null to signal the gateway to use another provider.
   */
  async generateEmbedding(_text) {
    return null
  }

  async generateDocumentation(apiData) {
    const { name, description, baseUrl, endpoints = [] } = apiData

    const endpointList = endpoints.slice(0, 8).map((ep) =>
      `- ${ep.method} ${ep.path}: ${ep.description || 'No description'}`
    ).join('\n')

    const prompt = `Generate comprehensive API documentation for the following API as a structured JSON object.

API: ${name}
Description: ${description || 'Not provided'}
Base URL: ${baseUrl || 'Not provided'}
Endpoints:
${endpointList || 'No endpoints listed'}

Return ONLY valid JSON with this structure:
{
  "overview": "string",
  "authentication": "string",
  "rateLimit": "string",
  "endpoints": [],
  "examples": { "javascript": "code", "python": "code", "curl": "code" },
  "errorHandling": "string",
  "bestPractices": ["string"]
}`

    const text = await this.generateText(prompt, {
      maxTokens: 3072,
      temperature: 0.2,
      systemPrompt: 'You are an expert API documentation writer. Always respond with valid JSON only.',
    })

    try {
      const jsonMatch = text.match(/```json\n?([\s\S]*?)\n?```/) || text.match(/(\{[\s\S]*\})/)
      if (jsonMatch) return JSON.parse(jsonMatch[1])
      return JSON.parse(text)
    } catch {
      return { raw: text, provider: 'groq', generatedAt: new Date().toISOString() }
    }
  }

  async generateCodeSnippets(endpoint) {
    const prompt = `Generate API code snippets for:
Method: ${endpoint.method}
Path: ${endpoint.path}
Base URL: ${endpoint.baseUrl || 'https://api.example.com'}

Return ONLY JSON: { "javascript": "...", "python": "...", "curl": "...", "go": "..." }`

    const text = await this.generateText(prompt, {
      maxTokens: 1536,
      temperature: 0.1,
      systemPrompt: 'You generate code snippets. Respond with valid JSON only.',
    })

    try {
      const jsonMatch = text.match(/```json\n?([\s\S]*?)\n?```/) || text.match(/(\{[\s\S]*\})/)
      if (jsonMatch) return JSON.parse(jsonMatch[1])
      return JSON.parse(text)
    } catch {
      return { raw: text }
    }
  }

  async generateInsight(healthData) {
    const prompt = `API Health Analysis. Data: ${JSON.stringify(healthData)}

Provide a 2-3 sentence technical insight about this API's health. Be specific about numbers, trends, and actionable recommendations. No pleasantries.`

    return this.generateText(prompt, {
      maxTokens: 200,
      temperature: 0.4,
      systemPrompt: 'You are a terse, expert API reliability engineer. Be direct and technical.',
    })
  }

  async composeWorkflow(description) {
    const prompt = `Design an API workflow for: ${description}

Return ONLY this JSON structure:
{
  "name": "string",
  "description": "string",
  "steps": [
    {
      "order": 1,
      "api": "string",
      "action": "string",
      "trigger": "string (only for first step)",
      "params": {},
      "description": "string"
    }
  ],
  "estimatedLatency": "string",
  "complexity": "low|medium|high"
}`

    const text = await this.generateText(prompt, {
      maxTokens: 1024,
      temperature: 0.5,
      systemPrompt: 'You design API workflows. Respond with valid JSON only.',
    })

    try {
      const jsonMatch = text.match(/```json\n?([\s\S]*?)\n?```/) || text.match(/(\{[\s\S]*\})/)
      if (jsonMatch) return JSON.parse(jsonMatch[1])
      return JSON.parse(text)
    } catch {
      return { raw: text }
    }
  }

  async semanticSearch(query, corpus) {
    // Groq has no embeddings endpoint: rank the compact catalog with the LLM
    const list = corpus.map((item, i) => `${i}|${item.name}|${(item.description || item.desc || '').slice(0, 90)}`).join('\n')
    const text = await this.generateText(
      `A developer searches an API catalog for: "${query}"\n\nCatalog (index|name|description):\n${list}\n\n` +
      'Return a JSON array with the indices of the most relevant APIs, best first, at most 10. Only include genuinely relevant ones.',
      { maxTokens: 600, temperature: 0, systemPrompt: 'Return only a JSON array of integers.' }
    )
    const m = String(text).match(/\[[\d,\s]*\]/)
    if (!m) throw new Error('Groq returned no ranking')
    return JSON.parse(m[0]).filter((i) => Number.isInteger(i) && i >= 0 && i < corpus.length).map((i) => corpus[i])
  }
}
