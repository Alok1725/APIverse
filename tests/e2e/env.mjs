/**
 * Settings for the browser tests. The app runs with these instead of
 * .env.local: Next.js never overrides a variable that is already set (even to
 * an empty string), so every secret below is blanked and nothing reaches
 * Supabase, Gmail, Upstash or an AI provider.
 */
import path from 'node:path'

export const E2E_DB_PORT = 54340
export const E2E_READY_PORT = 54341
export const E2E_APP_PORT = 4300
export const E2E_BASE_URL = `http://localhost:${E2E_APP_PORT}`
export const E2E_DB_URL = `postgresql://postgres:postgres@127.0.0.1:${E2E_DB_PORT}/postgres?sslmode=disable&connection_limit=1&pgbouncer=true`
export const OUTBOX_FILE = path.resolve('.e2e/outbox.jsonl') // emptied when the test database starts

export const APP_ENV = {
  NEXT_DIST_DIR: '.next-e2e',
  DATABASE_URL: E2E_DB_URL,
  DIRECT_URL: E2E_DB_URL,
  AUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else-0123456789',
  NEXTAUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else-0123456789',
  NEXTAUTH_URL: E2E_BASE_URL,
  AUTH_URL: E2E_BASE_URL,
  AUTH_TRUST_HOST: 'true',
  APP_URL: E2E_BASE_URL,
  NEXT_PUBLIC_APP_URL: E2E_BASE_URL,
  // Sessions re-read the account every 2 seconds, so a password reset signs others out quickly
  AUTH_RECHECK_SECONDS: '2',
  EMAIL_OUTBOX_FILE: OUTBOX_FILE,
  ADMIN_EMAILS: '',
  GMAIL_USER: '',
  GMAIL_APP_PASSWORD: '',
  RESEND_API_KEY: '',
  UPSTASH_REDIS_REST_URL: '',
  UPSTASH_REDIS_REST_TOKEN: '',
  GEMINI_API_KEY: '',
  GROQ_API_KEY: '',
  MISTRAL_API_KEY: '',
  OLLAMA_BASE_URL: 'http://127.0.0.1:9',
  GITHUB_CLIENT_ID: '',
  GITHUB_CLIENT_SECRET: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  CRON_SECRET: '',
}
