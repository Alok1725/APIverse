/**
 * Browser tests (npm run test:e2e). Starts a throwaway database, builds the
 * app into .next-e2e with test-only settings (tests/e2e/env.mjs), serves it on
 * port 4300 and drives Chromium against it. Nothing touches real services:
 * email goes to test-results/e2e-outbox.jsonl.
 */
import { defineConfig, devices } from '@playwright/test'
import { APP_ENV, E2E_APP_PORT, E2E_BASE_URL, E2E_READY_PORT } from './tests/e2e/env.mjs'

export default defineConfig({
  testDir: './tests/e2e',
  // One app, one in-memory database and one outbox file: run tests one at a time
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Started in order: the app is built and started only once the database is ready
  webServer: [
    {
      command: 'node tests/e2e/db-server.mjs',
      url: `http://127.0.0.1:${E2E_READY_PORT}/ready`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: `npx next build && npx next start -p ${E2E_APP_PORT}`,
      url: `${E2E_BASE_URL}/signin`,
      env: { ...APP_ENV, NODE_ENV: 'production' },
      // Never reuse whatever else is on the port: it could be running with real settings
      reuseExistingServer: false,
      timeout: 600_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
})
