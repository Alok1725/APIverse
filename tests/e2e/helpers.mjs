import { readFile } from 'node:fs/promises'
import { expect } from '@playwright/test'
import { totpAt, currentStep } from '../../lib/totp.js'
import { OUTBOX_FILE } from './env.mjs'

export const PASSWORD = 'e2e password 42'

/** The form's error message (not Next.js's own, empty route announcer, which is also an alert). */
export const notice = (page) => page.locator('.notice[role="alert"]')

let n = 0
/** A fresh address per test, so rate limits and earlier tests never get in the way. */
export const newEmail = (tag) => `${tag}-${Date.now()}-${++n}@example.com`

/** The link in the newest email with this subject sent to this address, waiting for it to arrive. */
export async function linkFromEmail(to, subject) {
  let found
  await expect.poll(async () => {
    const lines = (await readFile(OUTBOX_FILE, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((l) => JSON.parse(l))
    found = lines.filter((m) => m.to === to && m.subject === subject).at(-1)
    return !!found
  }, { message: `email "${subject}" to ${to}` }).toBe(true)
  const link = found.text.match(/https?:\/\/\S+/)?.[0]
  if (!link) throw new Error(`no link in "${subject}"`)
  const url = new URL(link)
  return url.pathname + url.search
}

/** Sign-up through the form, then the confirmation link from the email. */
export async function signUp(page, email, { name = 'E2E Tester', password = PASSWORD } = {}) {
  await page.goto('/signup')
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()

  await page.goto(await linkFromEmail(email, 'Confirm your email for APIverse'))
  await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible()
}

/** The email-and-password step of sign-in. */
export async function signIn(page, email, password = PASSWORD) {
  await page.goto('/signin')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

/**
 * The code an authenticator app shows. Each code works once, so the code that
 * turns 2FA on is the current one and the sign-in code is one step ahead
 * (still inside the window the server accepts), so it is always newer.
 */
export function authenticatorCode(secret, { ahead = 0 } = {}) {
  return totpAt(secret.replace(/\s/g, ''), currentStep() + ahead)
}

/** Turns on two-factor sign-in from the dashboard; returns the key and the recovery codes. */
export async function enableTwoFactor(page) {
  await page.goto('/dashboard')
  await page.getByRole('button', { name: 'Set up' }).click()
  const secret = (await page.locator('code').filter({ hasText: /^[A-Z2-7 ]{20,}$/ }).textContent()).trim()
  await page.getByLabel('Code').fill(authenticatorCode(secret))
  await page.getByRole('button', { name: 'Turn on' }).click()
  await expect(page.getByText('Save these recovery codes now.')).toBeVisible()
  const recoveryCodes = (await page.locator('pre').textContent()).trim().split('\n')
  expect(recoveryCodes).toHaveLength(8)
  return { secret, recoveryCodes }
}
