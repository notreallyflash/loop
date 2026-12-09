import { describe, expect, it } from 'vitest'
import type { ItemWithUrgency } from '@/features/items/api'
import { getUrgency, type Urgency } from '@/lib/expiry'
import { groupReminders } from './group'

// Fixed local "today": 9 Dec 2026, late evening.
const today = new Date(2026, 11, 9, 22, 0)

/** An item whose fetched urgency matches its date on `today` (as useActiveItems would give). */
const item = (name: string, date: string | null = null, on: Date = today) =>
  ({ id: name, name, date, urgency: getUrgency(date, on) }) as ItemWithUrgency

const summary = (items: ItemWithUrgency[], on: Date = today) =>
  groupReminders(items, on).groups.map((g) => [g.urgency, g.items.map((i) => i.name)])

describe('groupReminders', () => {
  it('groups passed, today and soon in urgency order and leaves out the rest', () => {
    const result = groupReminders(
      [
        item('Rice', '2027-01-01'),
        item('Yogurt', '2026-12-11'),
        item('Oats'),
        item('Milk', '2026-12-07'),
        item('Spinach', '2026-12-09'),
      ],
      today,
    )
    expect(result.groups.map((g) => [g.urgency, g.items.map((i) => i.name)])).toEqual([
      ['passed', ['Milk']],
      ['today', ['Spinach']],
      ['soon', ['Yogurt']],
    ])
    expect(result.attention.map((i) => i.name)).toEqual(['Milk', 'Spinach', 'Yogurt'])
    expect(result.total).toBe(3)
    expect(result.undated).toBe(1)
  })

  it('puts −1, 0, 1, 3 and 4 days in the right place', () => {
    const items = [
      item('Four', '2026-12-13'),
      item('Three', '2026-12-12'),
      item('One', '2026-12-10'),
      item('Zero', '2026-12-09'),
      item('MinusOne', '2026-12-08'),
    ]
    expect(summary(items)).toEqual([
      ['passed', ['MinusOne']],
      ['today', ['Zero']],
      ['soon', ['One', 'Three']],
    ])
  })

  it('handles month and year ends on the local calendar', () => {
    const nye = new Date(2026, 11, 31, 23, 59)
    const items = [
      item('Dec30', '2026-12-30', nye),
      item('Dec31', '2026-12-31', nye),
      item('Jan3', '2027-01-03', nye),
      item('Jan4', '2027-01-04', nye),
    ]
    expect(summary(items, nye)).toEqual([
      ['passed', ['Dec30']],
      ['today', ['Dec31']],
      ['soon', ['Jan3']],
    ])
  })

  it('recomputes urgency on the given day, so a list fetched yesterday is not stale', () => {
    const yesterday = new Date(2026, 11, 8, 23, 59)
    // Fetched just before midnight: Spinach was "Use today", Yogurt "Not urgent" (4 days).
    const fetched = [
      item('Spinach', '2026-12-08', yesterday),
      item('Yogurt', '2026-12-12', yesterday),
    ]
    expect(fetched.map((i) => i.urgency)).toEqual(['today', 'later'])

    const result = groupReminders(fetched, today)
    expect(summary(fetched)).toEqual([
      ['passed', ['Spinach']],
      ['soon', ['Yogurt']],
    ])
    // Returned items carry the fresh urgency, so their badges match their date text.
    expect(result.attention.map((i) => i.urgency)).toEqual(['passed', 'soon'])
    // The fetched objects are left as they were.
    expect(fetched.map((i) => i.urgency)).toEqual(['today', 'later'])
  })

  it('never reminds about items with no date, however their urgency was stored', () => {
    const odd = { id: 'x', name: 'Oats', date: null, urgency: 'soon' as Urgency } as ItemWithUrgency
    const result = groupReminders([odd], today)
    expect(result).toMatchObject({ total: 0, undated: 1, groups: [] })
  })

  it('omits empty groups', () => {
    expect(summary([item('Yogurt', '2026-12-11')])).toEqual([['soon', ['Yogurt']]])
  })

  it('orders each group by labelled date, then name', () => {
    const result = groupReminders(
      [item('Labneh', '2026-12-12'), item('Cheese', '2026-12-10'), item('Apples', '2026-12-12')],
      today,
    )
    expect(result.groups[0]!.items.map((i) => i.name)).toEqual(['Cheese', 'Apples', 'Labneh'])
  })

  it('returns nothing to remind about for an empty or relaxed inventory', () => {
    expect(groupReminders([], today)).toEqual({ groups: [], attention: [], total: 0, undated: 0 })
    expect(groupReminders([item('Rice', '2027-01-01')], today).total).toBe(0)
  })
})
