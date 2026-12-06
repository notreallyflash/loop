import { expect, test, type Page } from '@playwright/test'
import { signInAsDemo, signUpNewUser } from './helpers.ts'

// Demo seed (scripts/seed-demo.ts): 18 active items — 9 fridge, 2 freezer, 7 pantry.

const rows = (page: Page) => page.getByRole('main').getByRole('listitem')
const rowNames = async (page: Page) =>
  rows(page).evaluateAll((els) =>
    els.map((el) => el.querySelector('a > span:nth-child(2) > span:first-child')?.textContent),
  )

test.describe('inventory (demo household)', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsDemo(page, '/inventory')
    await expect(page).toHaveURL(/\/inventory$/)
    await expect(page.getByText('18 items', { exact: true })).toBeVisible()
  })

  test('lists real items with category, storage, quantity and status', async ({
    page,
  }, testInfo) => {
    await expect(page.getByRole('heading', { name: 'Your inventory' })).toBeVisible()
    await expect(rows(page)).toHaveCount(18)

    const spinach = page.getByRole('link', { name: /^Spinach/ })
    for (const part of ['Vegetables', 'Fridge', '1 bag']) await expect(spinach).toContainText(part)
    await expect(spinach).toContainText('Best before today')
    await expect(spinach).toContainText('Use today')
    await expect(spinach).toContainText('Added 2 d ago')

    await expect(page.getByRole('link', { name: /^Greek yogurt/ })).toContainText('2 cups')
    await expect(page.getByRole('link', { name: /^Oats/ })).toContainText('No date recorded')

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
    await expect(page.getByText('2 items of 18')).toBeVisible()
    await expect
      .poll(async () => (await rowNames(page)).sort())
      .toEqual(['Chicken breast', 'Frozen berries'])

    await storage.getByRole('button', { name: 'Pantry' }).click()
    await expect(page.getByText('7 items of 18')).toBeVisible()

    await storage.getByRole('button', { name: 'All' }).click()
    await expect(page.getByText('18 items', { exact: true })).toBeVisible()
  })

  test('searches by name and category', async ({ page }) => {
    const search = page.getByRole('searchbox', { name: 'Search items' })
    await search.fill('yog')
    await expect(page.getByText('1 item of 18')).toBeVisible()
    await expect.poll(() => rowNames(page)).toEqual(['Greek yogurt'])

    await search.fill('dairy')
    await expect(page.getByText('5 items of 18')).toBeVisible()
  })

  test('sorts by expiry and by name', async ({ page }) => {
    const sort = page.getByRole('combobox', { name: 'Sort items by' })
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
    await expect(rows(page)).toHaveCount(18)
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
  await expect(page.getByText('18 items', { exact: true })).toBeVisible()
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
  await expect(page.getByText('18 items', { exact: true })).toBeVisible()
})

test('new users see an empty inventory with a call to action', async ({ page }) => {
  await signUpNewUser(page)
  await page.goto('/inventory')
  await expect(page.getByText('Your inventory is empty')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add an item' })).toHaveAttribute('href', '/add')
})
