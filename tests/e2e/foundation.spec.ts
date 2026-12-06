import { expect, test } from '@playwright/test'

const DEMO_EMAIL = process.env.DEMO_EMAIL ?? 'demo@loop.test'
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'loop-demo-2026'

test('redirects signed-out visitors to sign in', async ({ page }) => {
  await page.goto('/inventory')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test('shows a friendly error for wrong credentials', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('don’t match')
})

test('demo account signs in and sees its household', async ({ page }, testInfo) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByRole('heading', { name: 'What needs your attention?' })).toBeVisible()
  await expect(page.getByText('Good', { exact: false }).first()).toContainText('Noor')
  await expect(page.getByText(/\d+ items need your attention/)).toBeVisible()
  await expect(page.getByText('Spinach')).toBeVisible()
  await expect(page.getByText('Use today').first()).toBeVisible()

  // Navigation pattern depends on viewport.
  const nav = page.getByRole('navigation', { name: 'Primary' })
  await expect(nav).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Today' })).toHaveAttribute('aria-current', 'page')

  // Layout must never scroll sideways (393px Figma frame).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )

  await page.screenshot({ path: `test-results/today-${testInfo.project.name}.png`, fullPage: true })

  await nav.getByRole('link', { name: 'Inventory' }).click()
  await expect(page).toHaveURL(/\/inventory$/)
  await expect(page.getByRole('heading', { name: 'Your inventory' })).toBeVisible()
})

test('new users get their own empty household', async ({ page }) => {
  const email = `e2e-${Date.now()}-${test.info().project.name}@loop.test`
  await page.goto('/signup')
  await page.getByLabel('Your name').fill('Fatima')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-long-password')
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page.getByRole('heading', { name: 'What needs your attention?' })).toBeVisible()
  await expect(page.getByText('Nothing needs attention')).toBeVisible()
  await expect(page.getByText('Spinach')).toHaveCount(0)
})
