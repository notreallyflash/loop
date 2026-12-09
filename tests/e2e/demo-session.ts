import type { Page } from '@playwright/test'

/**
 * Keeps E2E runs from signing the shared demo account out everywhere.
 *
 * The app now signs out of the current device only (`src/features/auth/sign-out.ts`, scope
 * `local`). This guard stays as a second line of defence until that has been verified live, and
 * against any future change back to Supabase's default `global` scope, which revokes every session
 * the user has on every device (a presenter's laptop included). A test signed in as the demo
 * account must never send a sign-out request of any scope: this blocks it in the browser, before
 * it leaves the page, and records it.
 *
 * Tests that could reach a sign-out control assert `blocked` is empty. Note that blocking alone
 * does not make a test fail: with `local`, auth-js removes the session on this device before the
 * request, so the page still reaches /login. The empty-record assertion is what fails the test.
 *
 * Sign-out itself is covered with a run-scoped account (`demo-journey.spec.ts`), where revoking
 * every session is harmless.
 */
export type DemoSessionGuard = { readonly blocked: string[] }

/** True for Supabase Auth's sign-out endpoint, whatever the scope in its query string. */
export const isSignOutRequest = (url: URL) => /\/auth\/v1\/logout\/?$/.test(url.pathname)

/** Install before the demo account signs in; the route lasts for the page. */
export async function guardDemoSession(page: Pick<Page, 'route'>): Promise<DemoSessionGuard> {
  const guard: DemoSessionGuard = { blocked: [] }
  await page.route(isSignOutRequest, async (route) => {
    guard.blocked.push(route.request().url())
    await route.abort('blockedbyclient')
  })
  return guard
}
