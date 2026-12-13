import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Unit tests run in plain Node: no browser, no database, no network.
// The env below forces local fallbacks (in-memory Redis, no AI keys, no email),
// so a test can never spend a free-tier quota or touch production data.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.js'],
    env: {
      AUTH_SECRET: 'test-only-auth-secret',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      MISTRAL_API_KEY: '',
      OLLAMA_BASE_URL: 'http://127.0.0.1:9',
      GMAIL_USER: '',
      GMAIL_APP_PASSWORD: '',
      RESEND_API_KEY: '',
    },
    coverage: {
      provider: 'v8',
      include: ['lib/**/*.js', 'monitor/lib/**/*.js'],
      reporter: ['text-summary', 'text'],
    },
  },
})
