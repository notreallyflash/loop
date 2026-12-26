import { describe, expect, it } from 'vitest'
import type { ItemWithUrgency } from '@/features/items/api'
import type { Urgency } from '@/lib/expiry'
import { pickCheckFirst } from './check-first'

const make = (urgency: Urgency, count: number) =>
  Array.from(
    { length: count },
    (_, i) => ({ id: `${urgency}${i + 1}`, urgency }) as ItemWithUrgency,
  )

/** Ids of the rows shown for this many passed, today and soon items, in Reminders order. */
const shown = (passed: number, today: number, soon: number) =>
  pickCheckFirst([...make('passed', passed), ...make('today', today), ...make('soon', soon)]).map(
    (item) => item.id,
  )

describe('pickCheckFirst', () => {
  it.each([
    // passed, today, soon → rows
    [4, 2, 4, ['passed1', 'passed2', 'today1', 'today2']], // a backlog doesn't hide today's items
    [4, 0, 2, ['passed1', 'passed2', 'soon1', 'soon2']],
    [1, 1, 6, ['passed1', 'today1', 'soon1', 'soon2']], // the demo on its seed day
    [2, 6, 0, ['passed1', 'passed2', 'today1', 'today2']],
    [0, 1, 9, ['today1', 'soon1', 'soon2', 'soon3']],
    // Too few others to fill the list: passed items take the spare rows.
    [5, 0, 1, ['passed1', 'passed2', 'passed3', 'soon1']],
    [5, 0, 0, ['passed1', 'passed2', 'passed3', 'passed4']],
    // Fewer than four in all: every one is shown.
    [3, 0, 0, ['passed1', 'passed2', 'passed3']],
    [2, 1, 0, ['passed1', 'passed2', 'today1']],
    [0, 0, 0, []],
  ])('%i passed, %i today, %i soon', (passed, today, soon, rows) => {
    expect(shown(passed, today, soon)).toEqual(rows)
  })

  it('leaves the list it was given alone', () => {
    const attention = [...make('passed', 4), ...make('today', 2)]
    const before = [...attention]
    pickCheckFirst(attention)
    expect(attention).toEqual(before)
  })
})
