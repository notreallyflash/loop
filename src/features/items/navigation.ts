/** Router state passed to item screens so "back" returns where the person came from. */
export type ItemNavState = { from?: string; notice?: 'added' | 'saved' } | null

/**
 * The same router state without its one-time notice. Item details shows the
 * notice once, then replaces the history entry with this so a reload or a
 * Back/Forward visit doesn't show "Added" or "Changes saved" again.
 */
export function withoutNotice(state: ItemNavState): ItemNavState {
  if (!state) return null
  const { notice: _notice, ...rest } = state
  return rest
}

/** Screens (exact paths) that item screens return to by name. */
const NAMED_ORIGINS: Record<string, string> = {
  '/': 'Today',
  '/reminders': 'Reminders',
  '/insights': 'Insights',
}

/** Back target for item screens: Today, Reminders, Insights, or Inventory with its filters intact. */
export function backTarget(state: ItemNavState): { to: string; label: string } {
  const from = state?.from
  if (from && Object.hasOwn(NAMED_ORIGINS, from)) return { to: from, label: NAMED_ORIGINS[from]! }
  if (from?.startsWith('/inventory')) return { to: from, label: 'Inventory' }
  return { to: '/inventory', label: 'Inventory' }
}
