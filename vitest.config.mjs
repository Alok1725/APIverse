import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { TEST_DB_URL } from './tests/integration/dbUrl.mjs'

// Two projects:
//  - unit: plain Node, no database, no network
//  - integration: a throwaway in-memory Postgres (PGlite) with the real schema
// The env below forces local fallbacks (in-memory Redis, no AI keys, no email),
// so a test can never spend a free-tier quota or touch production data.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    environment: 'node',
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
      GITHUB_CLIENT_ID: '',
      GOOGLE_CLIENT_ID: '',
      APP_URL: 'https://apiverse.test',
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.js'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.js'],
          globalSetup: ['tests/integration/globalSetup.mjs'],
          env: { DATABASE_URL: TEST_DB_URL, DIRECT_URL: TEST_DB_URL },
          fileParallelism: false, // one shared database
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['lib/**/*.js', 'monitor/**/*.js', 'auth.js', 'app/api/**/*.js'],
      reporter: ['text-summary', 'text'],
    },
  },
})
