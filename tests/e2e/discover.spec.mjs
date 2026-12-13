import { test, expect } from '@playwright/test'

// The throwaway database holds three APIs (tests/e2e/db-server.mjs)

test('Discover lists the catalog, searches it and opens an API', async ({ page }) => {
  await page.goto('/discover')
  for (const name of ['Weatherly', 'Mailbird Send', 'Paystream']) {
    await expect(page.getByRole('heading', { name, level: 3 })).toBeVisible()
  }

  // Without AI providers, search falls back to keywords
  await page.getByPlaceholder(/describe what you need/).fill('transactional email')
  await expect(page).toHaveURL(/q=transactional/)
  await expect(page.getByRole('heading', { name: 'Mailbird Send', level: 3 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Weatherly', level: 3 })).toHaveCount(0)

  await page.getByRole('heading', { name: 'Mailbird Send', level: 3 }).click()
  await expect(page).toHaveURL(/\/discover\/mailbird-send$/)
  await expect(page.getByRole('heading', { name: 'Mailbird Send', level: 1 })).toBeVisible()
  await expect(page.locator('section').filter({ has: page.getByRole('heading', { name: 'About' }) })).toContainText('Send transactional email with templates')
})

test('an unknown API says so', async ({ page }) => {
  await page.goto('/discover/no-such-api')
  await expect(page.getByText('There is no API with this name in the catalog.')).toBeVisible()
  await page.getByRole('link', { name: 'Back to Discover' }).click()
  await expect(page).toHaveURL(/\/discover$/)
})
