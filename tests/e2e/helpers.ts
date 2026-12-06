import { expect, type Page } from '@playwright/test'

export const DEMO_EMAIL = process.env.DEMO_EMAIL ?? 'demo@loop.test'
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'loop-demo-2026'

export async function signInAsDemo(page: Page, next = '/') {
  await page.goto(next === '/' ? '/login' : next)
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).not.toHaveURL(/\/login$/)
}

export async function signUpNewUser(page: Page, name = 'Fatima') {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@loop.test`
  await page.goto('/signup')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-long-password')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'What needs your attention?' })).toBeVisible()
  return email
}
