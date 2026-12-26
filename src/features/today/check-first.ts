import type { ItemWithUrgency } from '@/features/items/api'

/** Rows in Today's "Check first" list. */
export const CHECK_FIRST_LIMIT = 4
/** Rows that items whose date has passed may take while there is something else to show. */
export const MAX_PASSED = 2

/**
 * The few items Today shows, chosen from `groupReminders().attention` and kept in its order.
 * Items whose date has passed sort first, so a backlog of them could fill every row and hide what
 * is due today: they take at most MAX_PASSED rows, or more only when the rest can't fill the list.
 * Today only: Reminders always lists everything.
 */
export function pickCheckFirst(attention: readonly ItemWithUrgency[]): ItemWithUrgency[] {
  const passed = attention.filter((item) => item.urgency === 'passed')
  const upcoming = attention.filter((item) => item.urgency !== 'passed')
  const passedRows = Math.max(MAX_PASSED, CHECK_FIRST_LIMIT - upcoming.length)
  return [...passed.slice(0, passedRows), ...upcoming].slice(0, CHECK_FIRST_LIMIT)
}
