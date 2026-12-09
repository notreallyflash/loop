import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { DEMO_ACTIVE, DEMO_SHOPPING } from '../../scripts/demo-data.ts'
import { isMobileProject, navFor, openFromNav, pageHeading } from './app-nav.ts'
import { guardDemoSession, isSignOutRequest } from './demo-session.ts'
import { DEMO_EMAIL, DEMO_PASSWORD, NEW_USER_PASSWORD, signUpNewUser } from './helpers.ts'

// The walk-through a demo follows, end to end, at both viewports.
//
// The demo account is shared. The app signs out of the current device only (scope `local`), but a
// demo test still never signs it out: a slip back to Supabase's default `global` scope would revoke
// every session it has, the presenter's included. So the demo walk-through is read-only and stops
// at the Account page: its sign-out request is blocked in the browser and must never be sent.
// Signing in and out is walked through with this run's own account instead, where revoking every
// session is harmless and the account is removed by `npm run test:cleanup -- --run <id>`.
const DETAIL_ITEM = 'Spinach'

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login')
  await expect(pageHeading(page, 'Welcome back')).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(pageHeading(page, 'What needs your attention?')).toBeVisible()
}

/** Mobile: the top bar's Account icon link. Desktop: the sidebar's Account link (with email). */
async function openAccount(page: Page, testInfo: TestInfo) {
  const account = isMobileProject(testInfo)
    ? page.getByRole('navigation', { name: 'More' }).getByRole('link', { name: 'Account' })
    : page.getByRole('link', { name: /^Account/ })
  await account.click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(pageHeading(page, 'Account')).toBeVisible()
}

/** Clicks a sign-out control and checks the server confirmed it and the session is gone. */
async function signOutWith(page: Page, click: () => Promise<void>) {
  const response = page.waitForResponse((r) => isSignOutRequest(new URL(r.url())))
  await click()
  const signOut = await response
  // Current device only: the app must never send the global (every device) scope.
  expect(new URL(signOut.url()).searchParams.get('scope'), 'sign-out scope').toBe('local')
  expect(signOut.ok(), 'the server accepted the sign-out').toBe(true)
  await expect(page).toHaveURL(/\/login$/)
  await expect(pageHeading(page, 'Welcome back')).toBeVisible()

  // The session is gone, including after a reload: app pages ask to sign in again.
  await page.goto('/reminders')
  await expect(page).toHaveURL(/\/login$/)
  await page.reload()
  await expect(page).toHaveURL(/\/login$/)
}

test('demo walk-through: sign in and every screen, without signing the demo out', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  const uncaught: string[] = []
  page.on('pageerror', (error) => uncaught.push(error.message))
  const guard = await guardDemoSession(page)

  await test.step('sign in with the demo account', async () => {
    await signIn(page, DEMO_EMAIL, DEMO_PASSWORD)
  })

  await test.step('Today', async () => {
    await expect(page.getByText(/\d+ items? needs? your attention/)).toBeVisible()
    await expect(
      navFor(page, 'Today', testInfo).getByRole('link', { name: 'Today', exact: true }),
    ).toHaveAttribute('aria-current', 'page')
  })

  await test.step('Inventory', async () => {
    await openFromNav(page, 'Inventory', testInfo)
    await expect(page).toHaveURL(/\/inventory$/)
    await expect(pageHeading(page, 'Your inventory')).toBeVisible()
    await expect(page.getByText(`${DEMO_ACTIVE.length} items`, { exact: true })).toBeVisible()
  })

  await test.step('item details, and back to Inventory', async () => {
    await page.getByRole('link', { name: new RegExp(`^${DETAIL_ITEM}`) }).click()
    await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/)
    await expect(pageHeading(page, DETAIL_ITEM)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Item information' })).toBeVisible()
    await page.getByRole('main').getByRole('link', { name: 'Inventory', exact: true }).click()
    await expect(page).toHaveURL(/\/inventory$/)
  })

  await test.step('Shopping list', async () => {
    await openFromNav(page, 'Shopping list', testInfo)
    await expect(page).toHaveURL(/\/shopping$/)
    await expect(pageHeading(page, 'Shopping list')).toBeVisible()
    await expect(
      page.getByRole('heading', { name: `Your list (${DEMO_SHOPPING.length})` }),
    ).toBeVisible()
  })

  await test.step('Reminders', async () => {
    await openFromNav(page, 'Reminders', testInfo)
    await expect(page).toHaveURL(/\/reminders$/)
    await expect(pageHeading(page, 'Reminders')).toBeVisible()
    // The demo always has a passed date (a negative offset in the fixture), so a group shows.
    await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible()
  })

  await test.step('Insights', async () => {
    await openFromNav(page, 'Insights', testInfo)
    await expect(page).toHaveURL(/\/insights$/)
    await expect(pageHeading(page, 'Insights')).toBeVisible()
    await expect(page.getByRole('group', { name: 'Period' })).toBeVisible()
  })

  await test.step('Account offers sign-out (not pressed for the shared demo account)', async () => {
    await openAccount(page, testInfo)
    await expect(page.getByRole('main').getByText(DEMO_EMAIL)).toBeVisible()
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign out' })).toBeVisible()
  })

  expect(guard.blocked, 'the demo account must never be signed out').toEqual([])
  expect(uncaught, 'uncaught errors in the page').toEqual([])
})

test('sign in and out with this run’s own account, from Account and from the shell', async ({
  page,
}, testInfo) => {
  const uncaught: string[] = []
  page.on('pageerror', (error) => uncaught.push(error.message))
  const email = await signUpNewUser(page, 'Journey')

  await test.step('sign out from the Account page', async () => {
    await openAccount(page, testInfo)
    await expect(page.getByRole('main').getByText(email)).toBeVisible()
    await signOutWith(page, () =>
      page.getByRole('main').getByRole('button', { name: 'Sign out' }).click(),
    )
  })

  await test.step('sign in again with the same credentials, back to the page asked for', async () => {
    // After a sign-out the login page may still carry the last protected page asked for, and the
    // app rightly returns there after sign-in (RedirectIfAuthed). Ask for one on purpose, so the
    // destination is deterministic and the deep-link return is checked too.
    await page.goto('/inventory')
    await expect(page).toHaveURL(/\/login$/)
    await expect(pageHeading(page, 'Welcome back')).toBeVisible()
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password').fill(NEW_USER_PASSWORD)
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(/\/inventory$/)
    await expect(pageHeading(page, 'Your inventory')).toBeVisible()
  })

  await test.step('sign out from the shell', async () => {
    if (isMobileProject(testInfo)) {
      // The mobile shell has no sign-out button of its own: Account is the way out.
      await openAccount(page, testInfo)
      await signOutWith(page, () =>
        page.getByRole('main').getByRole('button', { name: 'Sign out' }).click(),
      )
    } else {
      await signOutWith(page, () =>
        page.getByRole('complementary').getByRole('button', { name: 'Sign out' }).click(),
      )
    }
  })

  expect(uncaught, 'uncaught errors in the page').toEqual([])
})

// ---- Two devices, one run-scoped account (needs the live local Auth server) ----

/** The Supabase session auth-js keeps in localStorage (`sb-<host>-auth-token`). */
async function storedSession(page: Page) {
  const stored = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.+-auth-token$/.test(k))
    return key ? { key, value: localStorage.getItem(key)! } : null
  })
  expect(stored, 'a stored Supabase session').not.toBeNull()
  return stored!
}

/** Writes a session back with its access token marked expired, so the next load must refresh. */
async function putExpiredSession(page: Page, stored: { key: string; value: string }) {
  await page.evaluate(({ key, value }) => {
    const session = JSON.parse(value) as { expires_at: number }
    // Any time in the past will do: 1 s after the epoch needs no clock.
    session.expires_at = 1
    localStorage.setItem(key, JSON.stringify(session))
  }, stored)
}

const isRefresh = (url: string) => {
  const u = new URL(url)
  return (
    u.pathname.endsWith('/auth/v1/token') && u.searchParams.get('grant_type') === 'refresh_token'
  )
}

test('signing out on one device leaves the other signed in, and revokes only its own session', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(120_000)
  const email = await signUpNewUser(page, 'TwoDevices')
  const origin = new URL(page.url()).origin

  // Device B: a separate browser context (its own storage), same account.
  const other = await browser.newContext()
  try {
    const deviceB = await other.newPage()
    await deviceB.goto(`${origin}/login`)
    await deviceB.getByLabel('Email').fill(email)
    await deviceB.getByLabel('Password').fill(NEW_USER_PASSWORD)
    await deviceB.getByRole('button', { name: 'Sign in' }).click()
    await expect(pageHeading(deviceB, 'What needs your attention?')).toBeVisible()

    // Device A keeps a copy of its session, then signs out (current device only).
    const deviceASession = await storedSession(page)
    await openAccount(page, testInfo)
    await signOutWith(page, () =>
      page.getByRole('main').getByRole('button', { name: 'Sign out' }).click(),
    )

    // Device B: force a token refresh. With a global sign-out its refresh token would be revoked
    // and it would land on /login; with the current-device sign-out it refreshes and stays.
    await putExpiredSession(deviceB, await storedSession(deviceB))
    const bRefresh = deviceB.waitForResponse((r) => isRefresh(r.url()))
    await deviceB.reload()
    expect((await bRefresh).ok(), 'device B can still refresh its session').toBe(true)
    await expect(pageHeading(deviceB, 'What needs your attention?')).toBeVisible()
    await expect(deviceB).not.toHaveURL(/\/login$/)

    // Device A: its old refresh token was revoked by the server, so even a copy of the old
    // session cannot sign it back in.
    await putExpiredSession(page, deviceASession)
    const aRefresh = page.waitForResponse((r) => isRefresh(r.url()))
    await page.goto('/')
    // 400 is the Auth server rejecting the token itself; a 5xx or a gateway error would not prove
    // revocation, so only 400 passes.
    const refused = await aRefresh
    expect(
      refused.status(),
      `device A’s old refresh token is revoked: ${await refused.text()}`,
    ).toBe(400)
    await expect(page).toHaveURL(/\/login$/)
  } finally {
    await other.close()
  }
})
