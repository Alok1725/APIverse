import { test, expect } from '@playwright/test'
import { PASSWORD, newEmail, linkFromEmail, signUp, signIn, authenticatorCode, enableTwoFactor, notice } from './helpers.mjs'

test('sign-up, confirm the email, sign in', async ({ page }) => {
  const email = newEmail('signup')

  // Before confirming, the right password only says "confirm your email first"
  await page.goto('/signup')
  await page.getByLabel('Name').fill('Ada Tester')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  await signIn(page, email)
  await expect(notice(page)).toContainText('Confirm your email first')

  // The link works once
  const link = await linkFromEmail(email, 'Confirm your email for APIverse')
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible()
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Link didn’t work' })).toBeVisible()

  await signIn(page, email, 'wrong password 1')
  await expect(notice(page)).toContainText('Email or password is incorrect')

  await signIn(page, email)
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Hi, Ada' })).toBeVisible()

  // Signed in: the sign-in page sends you on to the dashboard
  await page.goto('/signin')
  await expect(page).toHaveURL(/\/dashboard$/)
})

test('signed out, account pages lead to sign-in and back', async ({ page }) => {
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/signin\?callbackUrl=%2Fdashboard$/)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
})

test('two-factor sign-in: signed out until the code is entered', async ({ page }) => {
  const email = newEmail('totp')
  await signUp(page, email)
  await signIn(page, email)
  await expect(page).toHaveURL(/\/dashboard$/)
  const { secret } = await enableTwoFactor(page)
  await expect(page.getByText('8 recovery codes left')).toBeVisible()

  await page.context().clearCookies()
  await signIn(page, email)
  await expect(page).toHaveURL(/\/signin\/verify\?callbackUrl=%2Fdashboard$/)

  // Half signed in: public pages offer to finish, account pages and APIs treat you as signed out
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Finish sign-in' })).toBeVisible()
  expect((await page.request.get('/api/account/2fa')).status()).toBe(401)
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/signin\/verify/)

  await page.getByLabel('Code').fill('000000')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(notice(page)).toContainText('That code didn’t match')

  await page.getByLabel('Code').fill(authenticatorCode(secret, { ahead: 1 }))
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByRole('heading', { name: 'Hi, E2E' })).toBeVisible()
  expect((await page.request.get('/api/account/2fa')).status()).toBe(200)
})

test('two-factor sign-in with a recovery code, which then stops working', async ({ page }) => {
  const email = newEmail('recovery')
  await signUp(page, email)
  await signIn(page, email)
  await expect(page).toHaveURL(/\/dashboard$/)
  const { recoveryCodes } = await enableTwoFactor(page)

  await page.context().clearCookies()
  await signIn(page, email)
  await expect(page).toHaveURL(/\/signin\/verify/)
  await page.getByRole('button', { name: 'Lost your phone? Use a recovery code' }).click()
  await page.getByLabel('Recovery code').fill(recoveryCodes[0])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.getByText('7 recovery codes left')).toBeVisible()

  // The same code a second time is refused
  await page.context().clearCookies()
  await signIn(page, email)
  await expect(page).toHaveURL(/\/signin\/verify/)
  await page.getByRole('button', { name: 'Lost your phone? Use a recovery code' }).click()
  await page.getByLabel('Recovery code').fill(recoveryCodes[0])
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(notice(page)).toContainText('That recovery code didn’t work')
})

test('a password reset signs out other sessions', async ({ page, browser }) => {
  const email = newEmail('reset')
  await signUp(page, email)
  await signIn(page, email)
  await expect(page).toHaveURL(/\/dashboard$/)

  // A second browser resets the password from the emailed link
  const other = await browser.newContext()
  const tab = await other.newPage()
  await tab.goto('/forgot-password')
  await tab.getByLabel('Email').fill(email)
  await tab.getByRole('button', { name: 'Send reset link' }).click()
  await expect(tab.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
  const link = await linkFromEmail(email, 'Reset your APIverse password')
  await tab.goto(link)
  await tab.getByLabel('New password').fill('brand new pass 7')
  await tab.getByRole('button', { name: 'Change password' }).click()
  await expect(tab.getByRole('heading', { name: 'Password changed' })).toBeVisible()

  // The link works once
  await tab.goto(link)
  await expect(tab.getByRole('heading', { name: 'Link didn’t work' })).toBeVisible()
  await other.close()

  // The first browser is signed out at its next check (every 2 s in these tests)
  await expect.poll(async () => {
    await page.goto('/dashboard')
    return new URL(page.url()).pathname
  }, { timeout: 15_000 }).toBe('/signin')

  await signIn(page, email)
  await expect(notice(page)).toContainText('Email or password is incorrect')
  await signIn(page, email, 'brand new pass 7')
  await expect(page).toHaveURL(/\/dashboard$/)
})
