import { expect, test, type Page } from '@playwright/test'
import { DEMO_HISTORY } from '../../scripts/demo-data.ts'
import { openFromNav, pageHeading } from './app-nav.ts'
import { signInAsDemo, signUpNewUser } from './helpers.ts'

// Demo history (scripts/demo-data.ts): every entry has an outcome, a price and a change time, so
// the "All history" figures do not depend on the day the seed ran. "Last 30 days" does (change
// times are days before the seed day), so it is checked against those totals, not exact numbers.
// Everything here only reads the demo household; the one change is made in a new user's household.
const USED = DEMO_HISTORY.filter(([, , , , outcome]) => outcome === 'used').length
const DISCARDED = DEMO_HISTORY.filter(([, , , , outcome]) => outcome === 'discarded')
const CLOSED = DEMO_HISTORY.length
const USED_SHARE = Math.round((USED / CLOSED) * 100)
// Summed in fils, as the app does, then shown with three decimals (KWD).
const DISCARDED_VALUE = (
  DISCARDED.reduce((fils, [, , , price]) => fils + Math.round(price * 1000), 0) / 1000
).toFixed(3)
/** Most recently closed first; the page lists six. */
const NEWEST = [...DEMO_HISTORY].sort((a, b) => a[5] - b[5]).slice(0, 6)

const main = (page: Page) => page.getByRole('main')
const period = (page: Page) => page.getByRole('group', { name: 'Period' })
const counts = (page: Page) => page.getByRole('region', { name: 'Used and discarded' })
const value = (page: Page) =>
  page.getByRole('region', { name: 'Recorded value of discarded items' })
const historyLinks = (page: Page) => main(page).getByRole('list').getByRole('link')

test('demo insights: all history counts, recorded value and recent items', async ({
  page,
}, testInfo) => {
  await signInAsDemo(page)
  await openFromNav(page, 'Insights', testInfo)
  await expect(page).toHaveURL(/\/insights$/)
  await expect(pageHeading(page, 'Insights')).toBeVisible()

  // Defaults to the recent period.
  const recent = period(page).getByRole('button', { name: 'Last 30 days', exact: true })
  const all = period(page).getByRole('button', { name: 'All history', exact: true })
  await expect(recent).toHaveAttribute('aria-pressed', 'true')
  await expect(all).toHaveAttribute('aria-pressed', 'false')

  await all.click()
  await expect(all).toHaveAttribute('aria-pressed', 'true')
  await expect(recent).toHaveAttribute('aria-pressed', 'false')

  await expect(counts(page)).toContainText(`${USED} of ${CLOSED} items used (${USED_SHARE}%)`)
  await expect(value(page)).toContainText(DISCARDED_VALUE)
  await expect(value(page)).toContainText(
    `Price recorded for ${DISCARDED.length} of ${DISCARDED.length} discarded items.`,
  )
  // Every demo entry is priced, so nothing is left out of the value.
  await expect(value(page)).not.toContainText('aren’t included')

  await expect(historyLinks(page)).toHaveCount(NEWEST.length)
  for (const [index, [name, , , price, outcome]] of NEWEST.entries()) {
    const link = historyLinks(page).nth(index)
    await expect(link).toContainText(name)
    await expect(link).toContainText(price.toFixed(3))
    await expect(link).toContainText(outcome === 'used' ? 'Used' : 'Discarded')
  }

  // Layout must never scroll sideways (393px Figma frame).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await page.screenshot({
    path: `test-results/insights-${testInfo.project.name}.png`,
    fullPage: true,
  })
})

test('demo insights: the recent period never exceeds all history', async ({ page }, testInfo) => {
  await signInAsDemo(page)
  await openFromNav(page, 'Insights', testInfo)
  await expect(
    period(page).getByRole('button', { name: 'Last 30 days', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')

  // Depending on how long ago the demo was seeded, the window has some history or none.
  const nothing = main(page).getByText('Nothing in this period')
  await expect(counts(page).or(nothing)).toBeVisible()
  if (await nothing.isVisible()) {
    await main(page).getByRole('button', { name: 'View all history' }).click()
    await expect(
      period(page).getByRole('button', { name: 'All history', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(counts(page)).toContainText(`${USED} of ${CLOSED} items used`)
    return
  }

  // Read the sentence's own element: the region's text runs the figures together ("Discarded 1"
  // then "10 of 11 items used" reads "Discarded110 of 11 …"), so a regex over it misreads them.
  const sentence =
    (await counts(page)
      .getByText(/^\d+ of \d+ items? used/)
      .textContent()) ?? ''
  const match = /^(\d+) of (\d+) items? used/.exec(sentence)
  expect(match, `counts sentence in: ${sentence}`).not.toBeNull()
  const [used, closed] = [Number(match![1]), Number(match![2])]
  expect(closed).toBeGreaterThan(0)
  expect(closed).toBeLessThanOrEqual(CLOSED)
  expect(used).toBeLessThanOrEqual(USED)
  expect(closed - used).toBeLessThanOrEqual(DISCARDED.length)
  await expect(value(page)).toBeVisible()
})

test('a history item opens its details, and Back returns to Insights', async ({
  page,
}, testInfo) => {
  const [name, , , , outcome] = NEWEST[0]!
  await signInAsDemo(page)
  await openFromNav(page, 'Insights', testInfo)
  await period(page).getByRole('button', { name: 'All history', exact: true }).click()

  await historyLinks(page).first().click()
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/)
  await expect(pageHeading(page, name)).toBeVisible()
  await expect(page.getByText(outcome === 'used' ? /^Used · / : /^Discarded · /)).toBeVisible()
  // History is read-only here: no actions that would change the demo are offered.
  await expect(page.getByRole('button', { name: 'Mark as used' })).toHaveCount(0)

  await main(page).getByRole('link', { name: 'Insights', exact: true }).click()
  await expect(page).toHaveURL(/\/insights$/)
  await expect(pageHeading(page, 'Insights')).toBeVisible()
})

test('a new household has no history yet', async ({ page }, testInfo) => {
  await signUpNewUser(page, 'Dana')
  await openFromNav(page, 'Insights', testInfo)
  await expect(pageHeading(page, 'Insights')).toBeVisible()
  await expect(main(page).getByText('No history yet')).toBeVisible()
  await expect(main(page).getByRole('link', { name: 'Open inventory' })).toHaveAttribute(
    'href',
    '/inventory',
  )
  await expect(period(page)).toHaveCount(0)
  await expect(counts(page)).toHaveCount(0)
})

test('a discarded item without a price is counted but not valued', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  // The add form has no price field, so an item added in the app has no recorded price.
  await signUpNewUser(page, 'Maryam')
  await openFromNav(page, 'Add', testInfo)
  await expect(page.getByLabel('Category')).toBeEnabled()
  await page.getByLabel('Item name').fill('Parsley')
  await page.getByLabel('Category').selectOption({ label: 'Vegetables' })
  await page.getByRole('radio', { name: 'No date' }).check()
  await page.getByRole('button', { name: 'Save to inventory' }).click()
  await expect(pageHeading(page, 'Parsley')).toBeVisible()

  await page.getByRole('button', { name: 'Mark as discarded' }).click()
  await page
    .getByRole('dialog', { name: 'Mark as discarded?' })
    .getByRole('button', { name: 'Mark as discarded' })
    .click()
  await expect(page.getByText(/^Discarded · /)).toBeVisible()

  await openFromNav(page, 'Insights', testInfo)
  for (const label of ['Last 30 days', 'All history']) {
    await period(page).getByRole('button', { name: label, exact: true }).click()
    await expect(counts(page)).toContainText('0 of 1 item used (0%)')
    await expect(value(page)).toContainText(
      'No purchase price was recorded for the 1 discarded item.',
    )
    await expect(value(page)).not.toContainText('KWD')
    const row = historyLinks(page).filter({ hasText: 'Parsley' })
    await expect(row).toContainText('No price recorded')
    await expect(row).toContainText('Discarded')
  }
})

test('shows an error state with retry when insights fail to load', async ({ page }) => {
  await signInAsDemo(page)
  let fail = true
  // Browser-local: only this page's REST reads of items fail; the database is untouched.
  await page.route('**/rest/v1/items*', (route) =>
    fail ? route.fulfill({ status: 500, body: '{"message":"boom"}' }) : route.continue(),
  )
  await page.goto('/insights')
  await expect(pageHeading(page, 'Insights')).toBeVisible()
  await expect(main(page).getByText('We couldn’t load your insights')).toBeVisible({
    timeout: 15_000,
  })
  fail = false
  await main(page).getByRole('button', { name: 'Try again' }).click()
  await expect(counts(page).or(main(page).getByText('Nothing in this period'))).toBeVisible()
})
