import { getUrgency, URGENCY_RANK } from '@/lib/expiry'
import type { Item, ItemWithUrgency } from './api'

/** The item with its urgency on `today`'s local calendar date. */
export function withUrgency(item: Item, today: Date): ItemWithUrgency {
  return { ...item, urgency: getUrgency(item.date, today) }
}

/** Items with urgency on `today`, most urgent first (stable, so date order holds within a tier). */
export function withUrgencyByRank(items: readonly Item[], today: Date): ItemWithUrgency[] {
  return items
    .map((item) => withUrgency(item, today))
    .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency])
}
