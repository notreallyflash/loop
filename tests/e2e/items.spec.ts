import { expect, test, type Page } from '@playwright/test'
import { signInAsDemo, signUpNewUser } from './helpers.ts'

/** Local calendar date `offset` days from today, as the date input expects (YYYY-MM-DD). */
function localIso(offset: number) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Primary' })
const notice = (page: Page) => page.getByRole('main').getByRole('status')

async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
}

test('full item lifecycle: add, see everywhere, edit, use, undo, discard', async ({ page }) => {
  test.setTimeout(120_000) // one long journey through every screen
  await signUpNewUser(page)

  // --- Add ---------------------------------------------------------------
  await nav(page).getByRole('link', { name: 'Add' }).click()
  await expect(page.getByRole('heading', { name: 'Add an item' })).toBeVisible()
  await expectNoSidewaysScroll(page)

  await page.getByLabel('Item name').fill('Labneh')
  await page.getByLabel('Category').selectOption({ label: 'Dairy' })
  await page.getByLabel('Quantity').fill('2')
  await page.getByLabel('Unit').selectOption('tub')
  await page.getByRole('combobox', { name: 'Storage' }).selectOption('fridge')
  await page.getByRole('radio', { name: 'Use by' }).check()
  await page.getByRole('textbox', { name: 'Date', exact: true }).fill(localIso(1))
  await expect(page.getByText('Use by tomorrow')).toBeVisible() // live preview
  await page.getByLabel('Purchase price (KWD, optional)').fill('2.5')
  await page.getByRole('button', { name: 'Save to inventory' }).click()

  await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/)
  await expect(notice(page)).toContainText('Added to your inventory.')
  await expect(page.getByRole('heading', { name: 'Labneh', level: 1 })).toBeVisible()
  await expect(page.getByText('Expiring soon')).toBeVisible()
  await expect(page.getByText('Use by tomorrow')).toBeVisible()
  const info = page.getByRole('region', { name: 'Item information' })
  await expect(info).toContainText('2 tubs')
  await expect(info).toContainText('Use by')
  await expect(info).toContainText(/KWD\s2\.500/) // stored and shown with 3 decimals
  await expectNoSidewaysScroll(page)

  // The one-time notice doesn't come back on reload.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Labneh', level: 1 })).toBeVisible()
  await expect(notice(page)).toHaveCount(0)

  // --- It appears in Inventory and Today -----------------------------------
  await nav(page).getByRole('link', { name: 'Inventory' }).click()
  await expect(page.getByText('1 item', { exact: true })).toBeVisible()
  const row = page.getByRole('link', { name: /^Labneh/ })
  for (const part of ['Dairy', 'Fridge', '2 tubs', 'Expiring soon']) {
    await expect(row).toContainText(part)
  }

  await nav(page).getByRole('link', { name: 'Today' }).click()
  // The hero: count, breakdown by urgency, and a labelled action to Reminders.
  const hero = page.getByRole('link', { name: /1 item needs your attention/ })
  await expect(hero).toHaveAttribute('href', '/reminders')
  await expect(hero).toContainText('Expiring soon 1')
  await expect(hero).toContainText(/Review$/)

  // --- Open from Today; back returns to Today ------------------------------
  await page.getByRole('link', { name: /^Labneh/ }).click()
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Today', exact: true }),
  ).toBeVisible()

  // --- Edit -----------------------------------------------------------------
  await page.getByRole('link', { name: 'Edit item' }).click()
  await expect(page.getByRole('heading', { name: 'Edit item' })).toBeVisible()
  await expect(page.getByLabel('Item name')).toHaveValue('Labneh')
  await expect(page.getByRole('radio', { name: 'Use by' })).toBeChecked()
  // Categories load after the form: the item's own category stays selected, not the first one.
  await expect(page.getByLabel('Category')).toBeEnabled()
  await expect(page.getByLabel('Category').locator('option:checked')).toHaveText('Dairy')
  await expect(page.getByLabel('Purchase price (KWD, optional)')).toHaveValue('2.500')
  await page.getByLabel('Item name').fill('Labneh balls')
  await page.getByRole('radio', { name: 'Best before' }).check()
  await page.getByRole('textbox', { name: 'Date', exact: true }).fill(localIso(10))
  await page.getByRole('button', { name: 'Save changes' }).click()

  await expect(notice(page)).toContainText('Changes saved.')
  await expect(page.getByRole('heading', { name: 'Labneh balls', level: 1 })).toBeVisible()
  await expect(page.getByText('Not urgent')).toBeVisible()
  await expect(page.getByText('Best before in 10 days')).toBeVisible()

  // Back still goes to Today (where we came from), which no longer flags it.
  await page.getByRole('main').getByRole('link', { name: 'Today' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText('Nothing needs attention')).toBeVisible()

  await nav(page).getByRole('link', { name: 'Inventory' }).click()
  await expect(page.getByRole('link', { name: /^Labneh balls/ })).toContainText('Not urgent')

  // --- Mark as used, then undo ---------------------------------------------
  await page.getByRole('link', { name: /^Labneh balls/ }).click()
  await page.getByRole('button', { name: 'Mark as used' }).click()
  const dialog = page.getByRole('dialog', { name: 'Mark as used?' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Mark as used' }).click()
  await expect(dialog).toBeHidden()
  await expect(notice(page)).toContainText('Marked as used. It’s no longer in your inventory.')
  await expect(page.getByText(/^Used · /)).toBeVisible()

  await notice(page).getByRole('button', { name: 'Undo' }).click()
  await expect(notice(page)).toContainText('Moved back to your inventory.')
  await expect(page.getByText('Not urgent')).toBeVisible()

  // --- Discard: Escape cancels, then confirm -------------------------------
  await page.getByRole('button', { name: 'Mark as discarded' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Mark as used' })).toBeVisible()

  await page.getByRole('button', { name: 'Mark as discarded' }).click()
  await page
    .getByRole('dialog', { name: 'Mark as discarded?' })
    .getByRole('button', { name: 'Mark as discarded' })
    .click()
  await expect(notice(page)).toContainText('Marked as discarded.')
  const itemUrl = page.url()

  // It leaves active inventory and Today...
  await notice(page).getByRole('link', { name: 'Back to inventory' }).click()
  await expect(page.getByText('Your inventory is empty')).toBeVisible()
  await nav(page).getByRole('link', { name: 'Today' }).click()
  await expect(page.getByText('Nothing needs attention')).toBeVisible()

  // ...but stays in history and can be restored.
  await page.goto(itemUrl)
  await expect(page.getByText(/^Discarded · /)).toBeVisible()

  // History can't be edited through a typed /edit URL.
  await page.goto(`${itemUrl}/edit`)
  await expect(page.getByText('This item can’t be edited')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0)
  await page.getByRole('link', { name: 'View item' }).click()
  await expect(page.getByText(/^Discarded · /)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mark as used' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Move back to inventory' }).click()
  await expect(notice(page)).toContainText('Moved back to your inventory.')
  await nav(page).getByRole('link', { name: 'Inventory' }).click()
  await expect(page.getByText('1 item', { exact: true })).toBeVisible()
})

test('validates inline, saves an item with no date, and cancels', async ({ page }) => {
  test.setTimeout(90_000)
  await signUpNewUser(page)
  await page.goto('/add')
  await expect(page.getByLabel('Category')).toBeEnabled()

  await page.getByLabel('Quantity').fill('0')
  await page.getByRole('button', { name: 'Save to inventory' }).click()
  await expect(page.getByText('Enter the item’s name')).toBeVisible()
  await expect(page.getByText('Choose a category')).toBeVisible()
  await expect(page.getByText('Quantity must be more than 0')).toBeVisible()
  await expect(page.getByText('Choose the type of date on the label')).toBeVisible()
  await expect(page.getByLabel('Item name')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByLabel('Item name')).toBeFocused() // focus moves to the first problem
  await expect(page).toHaveURL(/\/add$/)

  // A date type needs a date.
  await page.getByRole('radio', { name: 'Expiry date' }).check()
  await page.getByRole('button', { name: 'Save to inventory' }).click()
  await expect(page.getByText('Enter the date on the label')).toBeVisible()

  // "No date" hides the date and saves without one.
  await page.getByLabel('Item name').fill('Rice flour')
  await page.getByLabel('Category').selectOption({ label: 'Grains' })
  await page.getByLabel('Quantity').fill('1.5')
  await page.getByLabel('Unit').selectOption('kg')
  await page.getByRole('combobox', { name: 'Storage' }).selectOption('pantry')
  await page.getByRole('radio', { name: 'No date' }).check()
  await expect(page.getByRole('textbox', { name: 'Date', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Save to inventory' }).click()

  await expect(page.getByRole('heading', { name: 'Rice flour', level: 1 })).toBeVisible()
  await expect(page.getByText('No date recorded').first()).toBeVisible()
  const info = page.getByRole('region', { name: 'Item information' })
  await expect(info).toContainText('1.5 kg')
  await expect(info).toContainText('Not recorded')

  // Cancel leaves the form without saving.
  await page.goto('/add')
  await page.getByLabel('Item name').fill('Never saved')
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(/\/inventory$/)
  await expect(page.getByText('1 item', { exact: true })).toBeVisible()
  await expect(page.getByText('Never saved')).toHaveCount(0)
})

test('shows a clear error when saving fails, and keeps what was typed', async ({ page }) => {
  // A new household of this run's own, never the demo: if the fake failure below ever stopped
  // matching, the save would only reach this run's account (removed by test:cleanup).
  await signUpNewUser(page, 'Leena')
  // Installed before the form opens: every write to items is answered here and never reaches the
  // server; reads go through.
  let blockedWrites = 0
  await page.route('**/rest/v1/items*', (route) => {
    if (['GET', 'HEAD'].includes(route.request().method())) return route.continue()
    blockedWrites++
    return route.fulfill({ status: 500, body: '{"message":"boom"}' })
  })
  await page.goto('/add')
  await expect(page.getByLabel('Category')).toBeEnabled()
  await page.getByLabel('Item name').fill('Dates')
  await page.getByLabel('Category').selectOption({ label: 'Fruit' })
  await page.getByRole('radio', { name: 'No date' }).check()
  await page.getByRole('button', { name: 'Save to inventory' }).click()

  await expect(page.getByRole('alert')).toContainText('We couldn’t save this item')
  await expect(page).toHaveURL(/\/add$/)
  await expect(page.getByLabel('Item name')).toHaveValue('Dates')
  await expect(page.getByRole('button', { name: 'Save to inventory' })).toBeEnabled()
  // The error came from the blocked save, and nothing was stored.
  expect(blockedWrites, 'save requests answered by the test').toBeGreaterThan(0)
  await page.goto('/inventory')
  await expect(page.getByText('Your inventory is empty')).toBeVisible()
})

test('shows not-found and load-error states on item details, with retry', async ({ page }) => {
  await signInAsDemo(page, '/items/not-a-real-id')
  await expect(page.getByText('We couldn’t find that item')).toBeVisible()

  await page.goto('/items/00000000-0000-4000-8000-000000000000')
  await expect(page.getByText('We couldn’t find that item')).toBeVisible()

  await page.goto('/inventory')
  const href = await page.getByRole('link', { name: /^Spinach/ }).getAttribute('href')

  let fail = true
  await page.route('**/rest/v1/items*', (route) =>
    fail ? route.fulfill({ status: 500, body: '{"message":"boom"}' }) : route.continue(),
  )
  await page.goto(href!)
  await expect(page.getByText('We couldn’t load this item')).toBeVisible({ timeout: 15_000 })
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Spinach', level: 1 })).toBeVisible()
})
