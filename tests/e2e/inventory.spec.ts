import { expect, test, type Page } from '@playwright/test'
import { addDays, differenceInCalendarDays, format, isValid, parse, subDays } from 'date-fns'
import { DEMO_ACTIVE, type Storage } from '../../scripts/demo-data.ts'
import { describeDate, getUrgency, URGENCY_LABEL } from '../../src/lib/expiry.ts'
import { pageHeading } from './app-nav.ts'
import { signInAsDemo, signUpNewUser } from './helpers.ts'

// Demo seed (scripts/demo-data.ts, written by scripts/seed-demo.ts): counts come from that data.
const TOTAL = DEMO_ACTIVE.length
const inStorage = (storage: Storage) => DEMO_ACTIVE.filter((r) => r[4] === storage).length

// Demo dates are day offsets from the local day the seed ran, which the test can't know. The item
// with offset 0 carries the seed day itself as its labelled date, so reading that one date back
// from its details page gives every demo date (seed day + offset). The expected wording is then
// computed for today's local date with the app's own rules (src/lib/expiry.ts), so these checks
// hold on any day after seeding, without a reseed.
const ANCHOR = DEMO_ACTIVE.find(([, , , , , , offset]) => offset === 0)!
const isoDay = (day: Date) => format(day, 'yyyy-MM-dd')

const rows = (page: Page) => page.getByRole('main').getByRole('listitem')
/** Demo names, longest first, so a name that begins another can never claim its row. */
const DEMO_NAMES = DEMO_ACTIVE.map(([name]) => name).sort((a, b) => b.length - a.length)
/** Each row's item name, in list order: the demo name its link's text starts with. */
const rowNames = async (page: Page) =>
  (await rows(page).getByRole('link').allTextContents()).map(
    (text) => DEMO_NAMES.find((name) => text.trim().startsWith(name)) ?? text,
  )

/** The local day the demo was seeded: the offset-0 item's "Labelled date" on its details page. */
async function demoSeedDay(page: Page): Promise<Date> {
  await page.getByRole('link', { name: new RegExp(`^${ANCHOR[0]}`) }).click()
  await expect(pageHeading(page, ANCHOR[0])).toBeVisible()
  const info = page.getByRole('region', { name: 'Item information' })
  await expect(info.getByRole('term').filter({ hasText: 'Labelled date' })).toBeVisible()
  const terms = (await info.getByRole('term').allTextContents()).map((t) => t.trim())
  const values = (await info.getByRole('definition').allTextContents()).map((t) => t.trim())
  const labelled = values[terms.indexOf('Labelled date')] ?? ''
  const day = parse(labelled, 'd MMM yyyy', new Date())
  expect(isValid(day), `labelled date of ${ANCHOR[0]}: "${labelled}"`).toBe(true)
  expect(
    differenceInCalendarDays(new Date(), day),
    'seed day is not after today',
  ).toBeGreaterThanOrEqual(0)
  return day
}

/** formatAddedAgo's wording (src/lib/format.ts) for an item added `daysBefore` the seed day. */
function addedAgo(seedDay: Date, daysBefore: number) {
  const days = differenceInCalendarDays(new Date(), subDays(seedDay, daysBefore))
  return days <= 0 ? 'Added today' : `Added ${days} d ago`
}

test.describe('inventory (demo household)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsDemo(page, '/inventory')
    await expect(page).toHaveURL(/\/inventory$/)
    await expect(page.getByText(`${TOTAL} items`, { exact: true })).toBeVisible()
  })

  test('lists real items with category, storage, quantity and status', async ({
    page,
  }, testInfo) => {
    await expect(page.getByRole('heading', { name: 'Your inventory' })).toBeVisible()
    await expect(rows(page)).toHaveCount(TOTAL)

    const spinach = page.getByRole('link', { name: /^Spinach/ })
    for (const part of ['Vegetables', 'Fridge', '1 bag']) await expect(spinach).toContainText(part)
    await expect(page.getByRole('link', { name: /^Greek yogurt/ })).toContainText('2 cups')
    await expect(page.getByRole('link', { name: /^Oats/ })).toContainText('No date recorded')

    // Every row's date wording, status badge and "Added" age, for today's local date.
    const seedDay = await demoSeedDay(page)
    await page.goBack()
    await expect(rows(page)).toHaveCount(TOTAL)
    for (const [name, , , , , dateType, offset, , addedDaysAgo] of DEMO_ACTIVE) {
      const iso = offset === null ? null : isoDay(addDays(seedDay, offset))
      const row = page.getByRole('link', { name: new RegExp(`^${name}`) })
      await expect(row).toContainText(describeDate(dateType, iso))
      await expect(row).toContainText(URGENCY_LABEL[getUrgency(iso)])
      await expect(row).toContainText(addedAgo(seedDay, addedDaysAgo))
    }

    // Layout must never scroll sideways (393px Figma frame).
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    )

    await page.screenshot({
      path: `test-results/inventory-${testInfo.project.name}.png`,
      fullPage: true,
    })
  })

  test('defaults to most recently added', async ({ page }) => {
    await expect
      .poll(async () => (await rowNames(page)).slice(0, 2))
      .toEqual(['Arabic bread', 'Milk'])
  })

  test('filters by storage location', async ({ page }) => {
    const storage = page.getByRole('group', { name: 'Storage' })
    await storage.getByRole('button', { name: 'Freezer' }).click()
    await expect(page).toHaveURL(/storage=freezer/)
    await expect(storage.getByRole('button', { name: 'Freezer' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(page.getByText(`${inStorage('freezer')} items of ${TOTAL}`)).toBeVisible()
    await expect
      .poll(async () => (await rowNames(page)).sort())
      .toEqual(['Chicken breast', 'Frozen berries'])

    await storage.getByRole('button', { name: 'Pantry' }).click()
    await expect(page.getByText(`${inStorage('pantry')} items of ${TOTAL}`)).toBeVisible()

    await storage.getByRole('button', { name: 'All' }).click()
    await expect(page.getByText(`${TOTAL} items`, { exact: true })).toBeVisible()
  })

  test('searches by name and category', async ({ page }) => {
    const search = page.getByRole('searchbox', { name: 'Search items' })
    await search.fill('yog')
    await expect(page.getByText(`1 item of ${TOTAL}`)).toBeVisible()
    await expect.poll(() => rowNames(page)).toEqual(['Greek yogurt'])

    await search.fill('dairy')
    await expect(page.getByText(`5 items of ${TOTAL}`)).toBeVisible()
  })

  test('sorts by labelled date and by name', async ({ page }) => {
    const sort = page.getByRole('combobox', { name: 'Sort items by' })
    // Chosen by value ("expiry"), not by the option's visible label. Urgency only grows as a date
    // gets nearer, so this order is the fixture's day-offset order on any day after seeding.
    await sort.selectOption('expiry')
    await expect(page).toHaveURL(/sort=expiry/)
    await expect.poll(async () => (await rowNames(page)).slice(0, 2)).toEqual(['Hummus', 'Spinach'])
    await expect.poll(async () => (await rowNames(page)).at(-1)).toBe('Oats')

    await sort.selectOption('name')
    await expect
      .poll(async () => (await rowNames(page)).slice(0, 3))
      .toEqual(['Arabic bread', 'Bananas', 'Basmati rice'])
  })

  test('keeps filters in the URL across reloads', async ({ page }) => {
    await page.goto('/inventory?storage=fridge&sort=name&q=a')
    await expect(page.getByRole('searchbox', { name: 'Search items' })).toHaveValue('a')
    await expect(page.getByRole('combobox', { name: 'Sort items by' })).toHaveValue('name')
    await page.reload()
    await expect(page.getByRole('button', { name: 'Fridge' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Fridge items matching "a" in name or category, A–Z
    await expect.poll(async () => (await rowNames(page))[0]).toBe('Cucumbers')
  })

  test('shows a no-results state that clears filters', async ({ page }) => {
    await page.getByRole('searchbox', { name: 'Search items' }).fill('caviar')
    await expect(page.getByText('No items match')).toBeVisible()
    await expect(page.getByText('Nothing matches “caviar”.')).toBeVisible()
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(page).toHaveURL(/\/inventory$/)
    await expect(rows(page)).toHaveCount(TOTAL)
  })

  test('rows link to item details', async ({ page }) => {
    await page.getByRole('link', { name: /^Spinach/ }).click()
    await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/)
  })
})

test('shows an error state with retry when loading fails', async ({ page }) => {
  await signInAsDemo(page)
  let fail = true
  await page.route('**/rest/v1/items*', (route) =>
    fail ? route.fulfill({ status: 500, body: '{"message":"boom"}' }) : route.continue(),
  )
  await page.goto('/inventory')
  await expect(page.getByText('We couldn’t load your inventory')).toBeVisible({ timeout: 15_000 })
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText(`${TOTAL} items`, { exact: true })).toBeVisible()
})

test('shows loading skeletons while items load', async ({ page }) => {
  await signInAsDemo(page)
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  await page.route('**/rest/v1/items*', async (route) => {
    await gate
    await route.continue()
  })
  await page.goto('/inventory')
  await expect(page.getByText('Loading items…')).toBeVisible()
  await expect(page.locator('[aria-busy="true"]')).toBeVisible()
  release()
  await expect(page.getByText(`${TOTAL} items`, { exact: true })).toBeVisible()
})

test('new users see an empty inventory with a call to action', async ({ page }) => {
  await signUpNewUser(page)
  await page.goto('/inventory')
  await expect(page.getByText('Your inventory is empty')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add an item' })).toHaveAttribute('href', '/add')
})
