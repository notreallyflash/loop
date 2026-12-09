import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { DEMO_ACTIVE, DEMO_SHOPPING, DEMO_SHOPPING_STORY } from '../../scripts/demo-data.ts'
import { openFromNav } from './app-nav.ts'
import { signInAsDemo, signUpNewUser } from './helpers.ts'

// The demo list comes from scripts/demo-data.ts, the source `npm run seed:demo` writes. Which open
// entries are already in stock (DEMO_SHOPPING_STORY) is checked against the matcher by unit tests.
// The demo list is only read here: every change is made in a new user's own household.
const { inStock, missing, completed } = DEMO_SHOPPING_STORY
const storageOf = (name: string) => DEMO_ACTIVE.find(([itemName]) => itemName === name)![4]

const entryRow = (page: Page, name: string) =>
  page.getByRole('main').getByRole('listitem').filter({ hasText: name })

/** Opens the list the way a user would: the top bar's "More" nav on mobile, the sidebar on desktop. */
async function openShoppingList(page: Page, testInfo: TestInfo) {
  await openFromNav(page, 'Shopping list', testInfo)
  await expect(page).toHaveURL(/\/shopping$/)
  await expect(page.getByRole('heading', { name: 'Shopping list', level: 1 })).toBeVisible()
}

test('demo list shows what is already in stock', async ({ page }, testInfo) => {
  await signInAsDemo(page)
  await openShoppingList(page, testInfo)

  await expect(
    page.getByRole('heading', { name: `Your list (${DEMO_SHOPPING.length})` }),
  ).toBeVisible()
  const card = page.getByRole('region').filter({ hasText: 'Check your inventory first' })
  await expect(card).toContainText(`${inStock.length} items already in stock`)

  for (const name of inStock) {
    await expect(card).toContainText(name)
    await expect(entryRow(page, name)).toContainText('In stock')
    await expect(entryRow(page, name)).toContainText(`Already in ${storageOf(name)}`)
  }

  // Genuinely missing: on the list, with no hint.
  for (const name of missing) {
    await expect(entryRow(page, name)).toBeVisible()
    await expect(entryRow(page, name)).not.toContainText('In stock')
    await expect(card).not.toContainText(name)
  }

  // A ticked entry is done: crossed out where it is, with no hint.
  for (const name of completed) {
    const row = entryRow(page, name)
    await expect(row.getByRole('checkbox')).toBeChecked()
    await expect(row.getByText(name, { exact: true })).toHaveCSS(
      'text-decoration-line',
      'line-through',
    )
    await expect(row).not.toContainText('In stock')
  }
  await expect(
    page.getByRole('button', { name: `Clear completed (${completed.length})` }),
  ).toBeVisible()

  // Layout must never scroll sideways (393px Figma frame).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
  await page.screenshot({
    path: `test-results/shopping-${testInfo.project.name}.png`,
    fullPage: true,
  })
})

test('add, tick, clear completed and remove, in your own household', async ({ page }, testInfo) => {
  await signUpNewUser(page, 'Huda')
  await openShoppingList(page, testInfo)
  await expect(page.getByText('Your list is empty')).toBeVisible()

  const field = page.getByLabel('Add to your list')
  const add = page.getByRole('button', { name: 'Add', exact: true })

  await add.click()
  await expect(page.getByText('Enter what you need')).toBeVisible()

  await field.fill('Lemons')
  await add.click()
  await expect(entryRow(page, 'Lemons')).toBeVisible()
  await expect(field).toHaveValue('')
  await field.fill('Basmati rice')
  await field.press('Enter')
  await expect(page.getByRole('heading', { name: 'Your list (2)' })).toBeVisible()
  // A new household has no inventory, so nothing is in stock.
  await expect(page.getByText('Check your inventory first')).toHaveCount(0)

  await entryRow(page, 'Lemons').getByRole('checkbox').check()
  await expect(entryRow(page, 'Lemons').getByRole('checkbox')).toBeChecked()
  // Ticking never moves a row: Lemons, added first, is still first.
  const rows = page.getByRole('main').getByRole('listitem')
  await expect(rows.first()).toContainText('Lemons')
  await expect(rows.first().getByText('Lemons', { exact: true })).toHaveCSS(
    'text-decoration-line',
    'line-through',
  )

  // Saved in the database, not just on screen.
  await page.reload()
  await expect(entryRow(page, 'Lemons').getByRole('checkbox')).toBeChecked()
  await expect(rows.first()).toContainText('Lemons')
  await expect(entryRow(page, 'Basmati rice').getByRole('checkbox')).not.toBeChecked()

  await page.getByRole('button', { name: 'Clear completed (1)' }).click()
  await expect(entryRow(page, 'Lemons')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Your list (1)' })).toBeVisible()

  await page.getByRole('button', { name: 'Remove Basmati rice' }).click()
  await expect(page.getByText('Your list is empty')).toBeVisible()
})

test('shows an error state with retry when the list fails to load', async ({ page }) => {
  await signInAsDemo(page)
  let fail = true
  await page.route('**/rest/v1/shopping_list_items*', (route) =>
    fail ? route.fulfill({ status: 500, body: '{"message":"boom"}' }) : route.continue(),
  )
  await page.goto('/shopping')
  await expect(page.getByText('We couldn’t load your list')).toBeVisible({ timeout: 15_000 })
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(
    page.getByRole('heading', { name: `Your list (${DEMO_SHOPPING.length})` }),
  ).toBeVisible()
})

test('a failed change is explained and the list is left as it was', async ({ page }) => {
  await signUpNewUser(page, 'Salem')
  await page.goto('/shopping')
  await page.getByLabel('Add to your list').fill('Bread')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(entryRow(page, 'Bread')).toBeVisible()

  await page.route('**/rest/v1/shopping_list_items*', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, body: '{"message":"boom"}' })
      : route.continue(),
  )
  await entryRow(page, 'Bread').getByRole('checkbox').click()
  await expect(page.getByRole('alert')).toContainText('We couldn’t update your list')
  // The optimistic tick is rolled back.
  await expect(entryRow(page, 'Bread').getByRole('checkbox')).not.toBeChecked()
})
