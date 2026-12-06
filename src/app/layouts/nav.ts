import type { IconName } from '@/components/icons/Icon'

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean }

/** Primary navigation — order and labels from the Figma bottom bar. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Today', icon: 'home', end: true },
  { to: '/inventory', label: 'Inventory', icon: 'inventory' },
  { to: '/add', label: 'Add', icon: 'add' },
  { to: '/insights', label: 'Insights', icon: 'insights' },
]
