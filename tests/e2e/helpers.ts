import { expect, type Page } from '@playwright/test'
import { demoCredentials } from '../../scripts/demo-data.ts'
import { currentRunId, testEmail } from '../support/test-run.ts'
import { guardDemoSession, type DemoSessionGuard } from './demo-session.ts'

export const { email: DEMO_EMAIL, password: DEMO_PASSWORD } = demoCredentials(process.env)

/** Password for the run-scoped accounts `signUpNewUser` makes (local test accounts only). */
export const NEW_USER_PASSWORD = 'a-long-password'

/**
 * Signs in as the shared demo account with its sign-out blocked (see `demo-session.ts`), so no
 * test can sign the demo account out on other devices. Assert `guard.blocked` is empty at the end
 * of a test that could reach a sign-out control.
 */
export async function signInAsDemo(page: Page, next = '/'): Promise<DemoSessionGuard> {
  const guard = await guardDemoSession(page)
  await page.goto(next === '/' ? '/login' : next)
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).not.toHaveURL(/\/login$/)
  return guard
}

export async function signUpNewUser(page: Page, name = 'Fatima') {
  const email = testEmail(currentRunId(), `e2e-${name}`)
  await page.goto('/signup')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(NEW_USER_PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'What needs your attention?' })).toBeVisible()
  return email
}
