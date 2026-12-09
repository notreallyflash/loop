import type { IconName } from '@/components/icons/Icon'

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean }

/** Primary navigation — order and labels from the Figma bottom bar (four tabs). */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Today', icon: 'home', end: true },
  { to: '/inventory', label: 'Inventory', icon: 'inventory' },
  { to: '/add', label: 'Add', icon: 'add' },
  { to: '/insights', label: 'Insights', icon: 'insights' },
]

/**
 * Everything else the app can do. Desktop lists these in the sidebar under the primary tabs;
 * mobile keeps Figma's four-tab bottom bar and shows them as icon links in the top bar, so both
 * layouts reach the same screens.
 */
export const SECONDARY_NAV_ITEMS: NavItem[] = [
  { to: '/shopping', label: 'Shopping list', icon: 'basket' },
  { to: '/reminders', label: 'Reminders', icon: 'bell' },
]

export const ACCOUNT_PATH = '/account'
