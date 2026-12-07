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

/** Back target for item screens: Today, or Inventory with its filters intact. */
export function backTarget(state: ItemNavState): { to: string; label: string } {
  const from = state?.from
  if (from === '/') return { to: '/', label: 'Today' }
  if (from?.startsWith('/inventory')) return { to: from, label: 'Inventory' }
  return { to: '/inventory', label: 'Inventory' }
}
