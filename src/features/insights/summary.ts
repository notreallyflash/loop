import { format, startOfDay, subDays } from 'date-fns'
import type { HistoryItem } from './api'

export type InsightsPeriod = 'recent' | 'all'

/** "Last 30 days" counts today and the 29 calendar days before it, on the local calendar. */
export const RECENT_DAYS = 30

export type PeriodSummary = {
  used: number
  discarded: number
  /** Discarded items with a recorded purchase price. */
  discardedPriced: number
  /** Sum of recorded purchase prices of discarded items; null when none has a price. */
  discardedValue: number | null
}

/** Local midnight at the start of the recent window. */
export function recentWindowStart(now: Date = new Date()): Date {
  return startOfDay(subDays(now, RECENT_DAYS - 1))
}

/** "10 Nov 2026 – today" style description of the period. */
export function describePeriod(period: InsightsPeriod, now: Date = new Date()): string {
  if (period === 'all') return 'Everything you’ve marked as used or discarded'
  return `${format(recentWindowStart(now), 'd MMM yyyy')} to today`
}

/** Items closed in the period. "All" includes items without a recorded change time. */
export function inPeriod(
  items: HistoryItem[],
  period: InsightsPeriod,
  now: Date = new Date(),
): HistoryItem[] {
  if (period === 'all') return items
  const start = recentWindowStart(now).getTime()
  return items.filter(
    (i) => i.status_changed_at !== null && new Date(i.status_changed_at).getTime() >= start,
  )
}

/**
 * Counts and recorded value for one period. Items without a price are not counted as zero:
 * the value covers only discarded items with a recorded price, and discardedPriced says how many.
 */
export function summarise(items: HistoryItem[]): PeriodSummary {
  let used = 0
  let discarded = 0
  let discardedPriced = 0
  // Sum in fils (integers) so three-decimal KWD amounts add up exactly.
  let fils = 0
  for (const item of items) {
    if (item.status === 'used') used++
    else if (item.status === 'discarded') {
      discarded++
      if (item.purchase_price !== null) {
        discardedPriced++
        fils += Math.round(item.purchase_price * 1000)
      }
    }
  }
  return {
    used,
    discarded,
    discardedPriced,
    discardedValue: discardedPriced === 0 ? null : fils / 1000,
  }
}
