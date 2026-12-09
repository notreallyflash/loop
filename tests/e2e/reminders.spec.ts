import { expect, test, type Page } from '@playwright/test'
import { DEMO_ACTIVE } from '../../scripts/demo-data.ts'
import { URGENCY_LABEL, type Urgency } from '../../src/lib/expiry.ts'
import { openFromNav, pageHeading } from './app-nav.ts'
import { signInAsDemo, signUpNewUser } from './helpers.ts'

// Demo dates are day offsets from the day the seed ran, so which group an item is in drifts each
// day after seeding. These tests therefore check structure, not per-day group contents. Two facts
// hold on any day after the seed: an item whose date had already passed when seeded is still
// passed, and an item with no date stays undated.
const ALWAYS_PASSED = DEMO_ACTIVE.filter(([, , , , , , offset]) => offset !== null && offset < 0)
const UNDATED = DEMO_ACTIVE.filter(([, , , , , , offset]) => offset === null)
const DEMO_NAMES = DEMO_ACTIVE.map(([name]) => name)

/** Reminder groups, most urgent first (src/features/reminders/group.ts REMINDER_URGENCIES). */
const REMINDER_ORDER: readonly Urgency[] = ['passed', 'today', 'soon']
const URGENCIES = Object.keys(URGENCY_LABEL) as Urgency[]

const main = (page: Page) => page.getByRole('main')
/** A group is a section labelled by its heading, e.g. "Date passed: 1 item". */
const group = (page: Page, urgency: Urgency) =>
  main(page).getByRole('region', { name: new RegExp(`^${URGENCY_LABEL[urgency]}\\b`) })
const groupHeadings = (page: Page) => main(page).getByRole('heading', { level: 2 })

test.beforeAll(() => {
  // Guards the assumptions above if the fixture changes.
  expect(ALWAYS_PASSED.length).toBeGreaterThan(0)
  expect(UNDATED.length).toBeGreaterThan(0)
})

test('demo reminders are grouped by urgency, most urgent first', async ({ page }, testInfo) => {
  await signInAsDemo(page)
  await openFromNav(page, 'Reminders', testInfo)
  await expect(page).toHaveURL(/\/reminders$/)
  await expect(pageHeading(page, 'Reminders')).toBeVisible()

  // Loaded: the always-passed group is there.
  const passed = group(page, 'passed')
  await expect(passed).toBeVisible()
  for (const [name] of ALWAYS_PASSED) {
    await expect(passed.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible()
  }

  // Every group heading is a reminder urgency label, in order, each at most once. "Not urgent" and
  // "No date recorded" never form a group.
  const headings = await groupHeadings(page).allTextContents()
  const shown = headings.map((text) => URGENCIES.find((u) => text.startsWith(URGENCY_LABEL[u])))
  expect(shown).toEqual(REMINDER_ORDER.filter((u) => shown.includes(u)))

  // In each group: the heading's count matches its rows, every row is a demo item, and every
  // row's badge says the group's urgency.
  for (const urgency of shown as Urgency[]) {
    const section = group(page, urgency)
    const links = section.getByRole('link')
    const count = await links.count()
    expect(count).toBeGreaterThan(0)
    await expect(section.getByRole('heading', { level: 2 })).toContainText(
      `${count} ${count === 1 ? 'item' : 'items'}`,
    )
    for (const text of await links.allTextContents()) {
      expect(DEMO_NAMES.some((name) => text.startsWith(name))).toBe(true)
      expect(text).toContain(URGENCY_LABEL[urgency])
    }
  }

  // Undated items are pointed out separately, labelled by the shared wording.
  await expect(page.getByRole('complementary', { name: URGENCY_LABEL.none })).toBeVisible()

  // Layout must never scroll sideways (393px Figma frame).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
})

test('a reminder opens its item, and Back returns to Reminders', async ({ page }, testInfo) => {
  const [name] = ALWAYS_PASSED[0]!
  await signInAsDemo(page)
  await openFromNav(page, 'Reminders', testInfo)

  await group(page, 'passed')
    .getByRole('link', { name: new RegExp(`^${name}`) })
    .click()
  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/)
  await expect(pageHeading(page, name)).toBeVisible()

  await main(page).getByRole('link', { name: 'Reminders', exact: true }).click()
  await expect(page).toHaveURL(/\/reminders$/)
  await expect(pageHeading(page, 'Reminders')).toBeVisible()
  await expect(group(page, 'passed')).toBeVisible()
})

test('a new household has nothing to be reminded about', async ({ page }, testInfo) => {
  await signUpNewUser(page, 'Reem')
  await openFromNav(page, 'Reminders', testInfo)
  await expect(pageHeading(page, 'Reminders')).toBeVisible()

  // Empty state offers adding an item (shown only once the items have loaded).
  await expect(main(page).getByRole('link', { name: 'Add an item' })).toHaveAttribute(
    'href',
    '/add',
  )
  await expect(groupHeadings(page)).toHaveCount(0)
  await expect(page.getByRole('complementary', { name: URGENCY_LABEL.none })).toHaveCount(0)
})

test('shows an error state with retry when reminders fail to load', async ({ page }) => {
  await signInAsDemo(page)
  let fail = true
  // Browser-local: only this page's REST reads of items fail; the database is untouched.
  await page.route('**/rest/v1/items*', (route) =>
    fail ? route.fulfill({ status: 500, body: '{"message":"boom"}' }) : route.continue(),
  )
  await page.goto('/reminders')
  await expect(pageHeading(page, 'Reminders')).toBeVisible()
  const retry = main(page).getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible({ timeout: 15_000 })
  await expect(groupHeadings(page)).toHaveCount(0)

  fail = false
  await retry.click()
  await expect(group(page, 'passed')).toBeVisible()
})
