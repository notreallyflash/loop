import { expect, test, type Page } from '@playwright/test'
import { pageHeading } from './app-nav.ts'
import { signInAsDemo } from './helpers.ts'

// Only reads: the demo account is used to be signed in; nothing is changed.
const NOT_FOUND = 'We couldn’t find that page'

async function expectNotFound(page: Page) {
  await expect(pageHeading(page, NOT_FOUND)).toBeVisible()
  await expect(page.getByText(/coming soon/i)).toHaveCount(0)
  // Shown inside the app, so navigation is still there.
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible()
}

test('an unknown address shows not-found, with a way to Today', async ({ page }) => {
  // Signing in from a deep link keeps the address: the not-found page appears after sign-in.
  await signInAsDemo(page, '/this-page-does-not-exist')
  await expect(page).toHaveURL(/\/this-page-does-not-exist$/)
  await expectNotFound(page)

  await page.getByRole('link', { name: 'Go to Today' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(pageHeading(page, 'What needs your attention?')).toBeVisible()
})

test('a mistyped nested address shows not-found, with a way to Inventory', async ({ page }) => {
  await signInAsDemo(page)
  await page.goto('/inventory/not/a/page')
  await expectNotFound(page)

  await page.getByRole('link', { name: 'Open inventory' }).click()
  await expect(page).toHaveURL(/\/inventory$/)
  await expect(pageHeading(page, 'Your inventory')).toBeVisible()
})

test('signed-out visitors to an unknown address are asked to sign in', async ({ page }) => {
  await page.goto('/this-page-does-not-exist')
  await expect(page).toHaveURL(/\/login$/)
  await expect(pageHeading(page, 'Welcome back')).toBeVisible()
  await expect(pageHeading(page, NOT_FOUND)).toHaveCount(0)
})
