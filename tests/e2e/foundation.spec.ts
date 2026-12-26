import { expect, test } from '@playwright/test'
import { addDays, format } from 'date-fns'
import { DEMO_ACCOUNT, DEMO_ACTIVE } from '../../scripts/demo-data.ts'
import { describeDate, URGENCY_LABEL } from '../../src/lib/expiry.ts'
import { currentRunId, testEmail } from '../support/test-run.ts'
import { pageHeading } from './app-nav.ts'
import { guardDemoSession } from './demo-session.ts'
import { DEMO_EMAIL, DEMO_PASSWORD } from './helpers.ts'

/** Dated demo items, earliest labelled date first (ties by name), as Today orders them. */
const DATED_BY_DATE = DEMO_ACTIVE.filter(([, , , , , , offset]) => offset !== null).sort(
  (a, b) => a[6]! - b[6]! || a[0].localeCompare(b[0]),
)
/** Local calendar date `offset` days from today (YYYY-MM-DD). */
const localIso = (offset: number) => format(addDays(new Date(), offset), 'yyyy-MM-dd')

test('redirects signed-out visitors to sign in', async ({ page }) => {
  await page.goto('/inventory')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test('shows a friendly error for wrong credentials', async ({ page }) => {
  await guardDemoSession(page)
  await page.goto('/login')
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill('not-the-password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('don’t match')
})

test('demo account signs in and sees its household', async ({ page }, testInfo) => {
  const guard = await guardDemoSession(page)
  await page.goto('/login')
  await page.getByLabel('Email').fill(DEMO_EMAIL)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()

  const main = page.getByRole('main')
  await expect(pageHeading(page, 'What needs your attention?')).toBeVisible()
  // The greeting word depends on the hour; only the name it greets is checked.
  await expect(main.getByText(new RegExp(`, ${DEMO_ACCOUNT.displayName}$`))).toBeVisible()
  await expect(page.getByText(/\d+ items need your attention/)).toBeVisible()

  // "Check first" lists the most urgent items, earliest labelled date first. Demo dates are offsets
  // from the seed day, so their order never changes, but each badge depends on how long ago the
  // seed ran: only what holds on every day after seeding is checked.
  const useFirst = main.getByRole('listitem')
  const [first, second] = DATED_BY_DATE
  expect(first[6], 'fixture: earliest date is before the seed day').toBeLessThan(0)
  expect(second[6], 'fixture: next date is the seed day').toBe(0)
  // The earliest date was already passed on the seed day, so it is always "Date passed".
  await expect(
    useFirst.nth(0).getByRole('link', { name: new RegExp(`^${first[0]}`) }),
  ).toBeVisible()
  await expect(useFirst.nth(0)).toContainText(URGENCY_LABEL.passed)
  // The next (offset 0) is "Use today" on the seed day and "Date passed" on any later day, and its
  // badge always agrees with its date wording.
  const next = useFirst.nth(1)
  await expect(next.getByRole('link', { name: new RegExp(`^${second[0]}`) })).toBeVisible()
  const onSeedDay = describeDate(second[5], localIso(0))
  if (((await next.textContent()) ?? '').includes(onSeedDay)) {
    await expect(next).toContainText(URGENCY_LABEL.today)
  } else {
    // "Best-before date passed yesterday" without "yesterday": also matches "… 3 days ago".
    await expect(next).toContainText(
      describeDate(second[5], localIso(-1)).replace(/ yesterday$/, ''),
    )
    await expect(next).toContainText(URGENCY_LABEL.passed)
  }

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
  expect(guard.blocked, 'the demo account must never be signed out').toEqual([])
})

test('new users get their own empty household', async ({ page }) => {
  const email = testEmail(currentRunId(), `e2e-signup-${test.info().project.name}`)
  await page.goto('/signup')
  await page.getByLabel('Your name').fill('Fatima')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-long-password')
  await page.getByRole('button', { name: 'Create account' }).click()

  await expect(page.getByRole('heading', { name: 'What needs your attention?' })).toBeVisible()
  await expect(page.getByText('Nothing needs attention')).toBeVisible()
  await expect(page.getByText('Spinach')).toHaveCount(0)
})
