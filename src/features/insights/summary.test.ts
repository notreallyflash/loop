import { describe, expect, it } from 'vitest'
import type { HistoryItem } from './api'
import { describePeriod, inPeriod, recentWindowStart, summarise } from './summary'

const item = (
  id: string,
  status: HistoryItem['status'],
  status_changed_at: string | null,
  purchase_price: number | null = null,
): HistoryItem => ({ id, name: id, status, status_changed_at, purchase_price })

// 9 Dec 2026, 10:00 local time.
const now = new Date(2026, 11, 9, 10)

describe('recent window', () => {
  it('starts at local midnight 29 days before today (30 calendar days)', () => {
    expect(recentWindowStart(now)).toEqual(new Date(2026, 10, 10))
    expect(describePeriod('recent', now)).toBe('10 Nov 2026 to today')
  })

  it('keeps items closed inside the window and drops older or undated ones', () => {
    const items = [
      item('inside', 'used', new Date(2026, 10, 10, 0, 0, 1).toISOString()),
      item('today', 'discarded', new Date(2026, 11, 9, 9).toISOString()),
      item('before', 'used', new Date(2026, 10, 9, 23, 59).toISOString()),
      item('undated', 'used', null),
    ]
    expect(inPeriod(items, 'recent', now).map((i) => i.id)).toEqual(['inside', 'today'])
    expect(inPeriod(items, 'all', now)).toHaveLength(4)
  })
})

describe('summarise', () => {
  it('counts used and discarded items', () => {
    const s = summarise([
      item('a', 'used', null),
      item('b', 'used', null, 1.5),
      item('c', 'discarded', null),
      item('d', 'active', null, 9),
    ])
    expect(s).toMatchObject({ used: 2, discarded: 1 })
  })

  it('sums only recorded prices of discarded items, exactly to the fils', () => {
    const s = summarise([
      item('a', 'discarded', null, 0.1),
      item('b', 'discarded', null, 0.2),
      item('c', 'discarded', null),
      item('d', 'used', null, 5),
    ])
    expect(s.discardedValue).toBe(0.3)
    expect(s.discardedPriced).toBe(2)
    expect(s.discarded).toBe(3)
  })

  it('never reports a value when no discarded item has a price', () => {
    expect(summarise([item('a', 'discarded', null)]).discardedValue).toBeNull()
    expect(summarise([]).discardedValue).toBeNull()
  })

  it('counts a recorded price of zero as a recorded price', () => {
    const s = summarise([item('a', 'discarded', null, 0)])
    expect(s).toMatchObject({ discardedPriced: 1, discardedValue: 0 })
  })
})
