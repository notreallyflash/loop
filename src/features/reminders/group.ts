import type { ItemWithUrgency } from '@/features/items/api'
import { getUrgency, type Urgency } from '@/lib/expiry'

/** The urgencies that need attention, most urgent first. "Not urgent" items never remind. */
export const REMINDER_URGENCIES = ['passed', 'today', 'soon'] as const satisfies readonly Urgency[]

export type ReminderUrgency = (typeof REMINDER_URGENCIES)[number]

export type ReminderGroup = { urgency: ReminderUrgency; items: ItemWithUrgency[] }

export type Reminders = {
  /** Non-empty groups only, in REMINDER_URGENCIES order. */
  groups: ReminderGroup[]
  /** Every item that needs attention, in display order (the groups, flattened). */
  attention: ItemWithUrgency[]
  /** Items across all groups. */
  total: number
  /** Active items with no labelled date: LOOP can't remind about these. */
  undated: number
}

const isReminder = (u: Urgency): u is ReminderUrgency =>
  (REMINDER_URGENCIES as readonly Urgency[]).includes(u)

/**
 * Groups active items by urgency on `today`'s local calendar date. Urgency is recomputed here from
 * each item's labelled date (same `getUrgency` rules), so a list fetched before local midnight is
 * not shown with yesterday's urgency, and the returned items carry the recomputed value so their
 * badges agree with their date text. Within a group, the earliest labelled date comes first, then
 * by name. Today and Reminders both use this, so they always show the same items in the same order.
 */
export function groupReminders(items: ItemWithUrgency[], today: Date = new Date()): Reminders {
  const byUrgency = new Map<ReminderUrgency, ItemWithUrgency[]>()
  let undated = 0
  for (const fetched of items) {
    const urgency = getUrgency(fetched.date, today)
    if (urgency === 'none') undated++
    if (!isReminder(urgency)) continue
    const item = urgency === fetched.urgency ? fetched : { ...fetched, urgency }
    const list = byUrgency.get(urgency) ?? []
    list.push(item)
    byUrgency.set(urgency, list)
  }

  const groups = REMINDER_URGENCIES.flatMap((urgency) => {
    const list = byUrgency.get(urgency)
    if (!list) return []
    // ISO dates ("YYYY-MM-DD") sort correctly as strings.
    list.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.name.localeCompare(b.name))
    return [{ urgency, items: list }]
  })
  const attention = groups.flatMap((g) => g.items)

  return { groups, attention, total: attention.length, undated }
}
