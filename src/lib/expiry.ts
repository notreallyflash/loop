/**
 * Expiry urgency rules. All day maths uses the user's *local calendar date*,
 * never timestamps, so an item never flips status at a UTC midnight.
 *
 * Wording keeps Use-by, Best-before and Expiry distinct and never makes a
 * food-safety claim — it only restates what the label says.
 */
import { differenceInCalendarDays, format } from 'date-fns'

export type DateType = 'use_by' | 'best_before' | 'expiry'

export type Urgency = 'passed' | 'today' | 'soon' | 'later' | 'none'

/** Thresholds in days. Kept in one place so they can become user settings. */
export type ExpiryThresholds = { soonMaxDays: number }

/** Beyond this many days, show the calendar date instead of a countdown. */
export const ABSOLUTE_DATE_AFTER_DAYS = 30

export const EXPIRY_THRESHOLDS: ExpiryThresholds = {
  /** 1..soonMaxDays days away = "Expiring soon"; beyond that = "Not urgent". */
  soonMaxDays: 3,
}

export const URGENCY_LABEL: Record<Urgency, string> = {
  passed: 'Date passed',
  today: 'Use today',
  soon: 'Expiring soon',
  later: 'Not urgent',
  none: 'No date recorded',
}

/** Sort weight — lower is more urgent. */
export const URGENCY_RANK: Record<Urgency, number> = {
  passed: 0,
  today: 1,
  soon: 2,
  later: 3,
  none: 4,
}

export const DATE_TYPE_LABEL: Record<DateType, string> = {
  use_by: 'Use by',
  best_before: 'Best before',
  expiry: 'Expiry date',
}

/** Add / Edit form: one line under the date-type buttons, for the type chosen. */
export const DATE_TYPE_HELP: Record<DateType, string> = {
  use_by: 'Enter the use-by date shown on the packaging.',
  best_before: 'Enter the best-before date. It indicates the manufacturer’s quality guidance.',
  expiry: 'Enter the expiry date shown on the label.',
}

const PASSED_LABEL: Record<DateType, string> = {
  use_by: 'Use-by date',
  best_before: 'Best-before date',
  expiry: 'Expiry date',
}

/** Parses a Postgres `date` ("YYYY-MM-DD") as a local calendar date. */
export function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) throw new Error(`Invalid date: ${iso}`)
  return new Date(y, m - 1, d)
}

export function daysUntil(dateIso: string, today: Date = new Date()): number {
  return differenceInCalendarDays(parseLocalDate(dateIso), today)
}

export function getUrgency(
  dateIso: string | null | undefined,
  today: Date = new Date(),
  thresholds: ExpiryThresholds = EXPIRY_THRESHOLDS,
): Urgency {
  if (!dateIso) return 'none'
  const days = daysUntil(dateIso, today)
  if (days < 0) return 'passed'
  if (days === 0) return 'today'
  if (days <= thresholds.soonMaxDays) return 'soon'
  return 'later'
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Human description of the labelled date, e.g. "Use by tomorrow",
 * "Best before in 3 days", "Use-by date passed 2 days ago",
 * "Best before 3 Aug 2027" (far-off dates).
 */
export function describeDate(
  dateType: DateType | null | undefined,
  dateIso: string | null | undefined,
  today: Date = new Date(),
): string {
  if (!dateType || !dateIso) return URGENCY_LABEL.none
  const days = daysUntil(dateIso, today)
  const label = DATE_TYPE_LABEL[dateType]

  if (days < 0) {
    const ago = -days
    return `${PASSED_LABEL[dateType]} passed ${ago === 1 ? 'yesterday' : `${plural(ago, 'day')} ago`}`
  }
  const lead = dateType === 'expiry' ? 'Expires' : label
  if (days === 0) return `${lead} today`
  if (days === 1) return `${lead} tomorrow`
  if (days > ABSOLUTE_DATE_AFTER_DAYS)
    return `${lead} ${format(parseLocalDate(dateIso), 'd MMM yyyy')}`
  return `${lead} in ${plural(days, 'day')}`
}

/*
 * Attention wording shared by Today and Reminders. "Needs attention" = Date passed, Use today or
 * Expiring soon. It names no date type (so it is right for Use-by, Best-before and Expiry alike)
 * and only restates the label: never whether something is safe.
 */

/** Count headline: "Nothing needs attention", "1 item needs your attention", "3 items need …". */
export function attentionSummary(count: number): string {
  if (count <= 0) return 'Nothing needs attention'
  return `${count} ${attentionAfterCount(count)}`
}

/**
 * The headline's words after the number ("item needs your attention"), for a layout that sets the
 * number on its own (Today's hero). Only for a count of 1 or more.
 */
export function attentionAfterCount(count: number): string {
  return `${count === 1 ? 'item needs' : 'items need'} your attention`
}

/** One line under the headline, explaining what "attention" means for this count. */
export function attentionDetail(
  count: number,
  thresholds: ExpiryThresholds = EXPIRY_THRESHOLDS,
): string {
  if (count <= 0)
    return `No labelled dates have passed or fall within the next ${plural(thresholds.soonMaxDays, 'day')}.`
  return count === 1
    ? 'Its labelled date has passed or is coming up.'
    : 'Their labelled dates have passed or are coming up.'
}

/** Reminders page description. Reminders are in-app only: no push or email claims. */
export const REMINDERS_DESCRIPTION =
  'Items whose labelled date has passed or is coming up. Shown here in the app only.'

/**
 * One line under each Reminders group heading: what to do next. Worded to read right for one item
 * or several and for all three date types, and never says whether something is safe.
 */
export const REMINDER_GUIDANCE: Record<Extract<Urgency, 'passed' | 'today' | 'soon'>, string> = {
  passed: 'Check the label, then open the item to mark it as used or discarded.',
  today: 'Plan to use today if you can.',
  soon: 'Plan to use in the next few days.',
}

/** Shown when there are items but none of them needs attention. */
export const ALL_CLEAR = {
  title: 'All clear',
  body: 'No items are close to their labelled date.',
} as const

/** Shown when there are no items at all, so nothing can need attention yet. */
export const NO_ITEMS_TO_REMIND =
  'Add items with their labelled date and LOOP will show here when one needs attention.'

/** Items with no labelled date are never in the attention list; this says so. */
export function undatedNote(count: number): string {
  return count === 1
    ? '1 item has no date recorded, so it isn’t included here.'
    : `${count} items have no date recorded, so they aren’t included here.`
}

/**
 * Item details "What next?" guidance. Restates the label only: no claims about
 * whether food is safe, and Use-by / Best-before / Expiry stay unnamed here so
 * the wording is correct for all three.
 */
export const NEXT_STEP: Record<Urgency, string> = {
  passed: 'The labelled date has passed. Check the label, then mark it as used or discarded.',
  today: 'The labelled date is today. Plan to use it today if you can.',
  soon: 'The labelled date is coming up. Plan to use it in the next few days.',
  later: 'Nothing to do yet. It’s comfortably ahead of its labelled date.',
  none: 'No date recorded. If the label has one, add it so LOOP can tell you when it’s coming up.',
}
