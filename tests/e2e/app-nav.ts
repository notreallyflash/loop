import { expect, type Page, type TestInfo } from '@playwright/test'

/**
 * App navigation at both Playwright viewports (src/app/layouts/AppShell.tsx, nav.ts):
 * - mobile (< 1024px): bottom bar "Primary" with the four tabs (Today, Inventory, Add, Insights)
 *   and a top bar "More" with Shopping list, Reminders and Account as labelled icon links;
 * - desktop: one sidebar "Primary" with every tab, Shopping list and Reminders.
 * Only one of the two layouts is visible at a time, so a nav name always matches one element.
 */

export type NavDestination =
  'Today' | 'Inventory' | 'Add' | 'Insights' | 'Shopping list' | 'Reminders'

const MOBILE_TOP_BAR: readonly NavDestination[] = ['Shopping list', 'Reminders']

export const isMobileProject = (testInfo: TestInfo) => testInfo.project.name === 'mobile'

/** The navigation landmark that holds `label` at this viewport. */
export function navFor(page: Page, label: NavDestination, testInfo: TestInfo) {
  const inTopBar = isMobileProject(testInfo) && MOBILE_TOP_BAR.includes(label)
  return page.getByRole('navigation', { name: inTopBar ? 'More' : 'Primary' })
}

/** Clicks the nav link for `label`, as a person would at this viewport, and checks it is current. */
export async function openFromNav(page: Page, label: NavDestination, testInfo: TestInfo) {
  const link = navFor(page, label, testInfo).getByRole('link', { name: label, exact: true })
  await link.click()
  await expect(link).toHaveAttribute('aria-current', 'page')
}

/** The page's single level-1 heading. */
export const pageHeading = (page: Page, name: string) =>
  page.getByRole('heading', { name, level: 1 })
