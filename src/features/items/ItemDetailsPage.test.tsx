import { act, cleanup, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { groupReminders } from '@/features/reminders/group'
import { describeDate, URGENCY_LABEL, type Urgency } from '@/lib/expiry'
import type { Item } from './api'
import { ItemDetailsPage } from './ItemDetailsPage'
import { db, itemRow, localTime, renderAt } from './test-support'
import { withUrgencyByRank } from './urgency'

vi.mock('@/lib/supabase', async () => (await import('./test-support')).supabaseMock())

const LABEL = /^(Date passed|Use today|Expiring soon|Not urgent|No date recorded)$/

/** The hero's status pill and the date line under it. */
const hero = () => {
  const section = screen.getByRole('heading', { level: 1 }).closest('section')!
  return {
    badge: within(section).getAllByText(LABEL)[0]?.textContent,
    date: section.querySelector('p.text-label')?.textContent,
  }
}

const renderDetails = (item: Item) =>
  renderAt(<ItemDetailsPage />, `/items/${item.id}`, '/items/:id')

beforeEach(() => {
  db.calls = []
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => vi.useRealTimers())

describe('ItemDetailsPage: badge stays on the current local day', () => {
  it('moves "Expiring soon" to "Use today" at local midnight without refetching', async () => {
    vi.setSystemTime(localTime(2026, 12, 9, 23, 59, 0))
    const yogurt = itemRow('Greek yogurt', 'use_by', '2026-12-10')
    db.rows = [yogurt]
    renderDetails(yogurt)
    await screen.findByRole('heading', { name: 'Greek yogurt' })
    expect(hero()).toEqual({ badge: 'Expiring soon', date: 'Use by tomorrow' })

    act(() => vi.advanceTimersByTime(60_000))
    expect(hero()).toEqual({ badge: 'Use today', date: 'Use by today' })
    expect(screen.getByText(/The labelled date is today/)).toBeInTheDocument()
    expect(db.calls).toHaveLength(1)
  })

  it('moves "Use today" to "Date passed" at local midnight', async () => {
    vi.setSystemTime(localTime(2026, 12, 9, 23, 59, 0))
    const hummus = itemRow('Hummus', 'best_before', '2026-12-09')
    db.rows = [hummus]
    renderDetails(hummus)
    await screen.findByRole('heading', { name: 'Hummus' })
    expect(hero()).toEqual({ badge: 'Use today', date: 'Best before today' })

    act(() => vi.advanceTimersByTime(60_000))
    expect(hero()).toEqual({
      badge: 'Date passed',
      date: 'Best-before date passed yesterday',
    })
    expect(db.calls).toHaveLength(1)
  })
})

describe('one urgency everywhere', () => {
  // Boundaries around EXPIRY_THRESHOLDS.soonMaxDays (3) for each date type, plus undated.
  const clock = localTime(2026, 12, 9, 18, 30)
  const rows = [
    itemRow('Passed use-by', 'use_by', '2026-12-08'),
    itemRow('Today best-before', 'best_before', '2026-12-09'),
    itemRow('One day expiry', 'expiry', '2026-12-10'),
    itemRow('Three days use-by', 'use_by', '2026-12-12'),
    itemRow('Four days best-before', 'best_before', '2026-12-13'),
    itemRow('No date', null, null),
  ]
  const expected: Record<string, Urgency> = {
    'Passed use-by': 'passed',
    'Today best-before': 'today',
    'One day expiry': 'soon',
    'Three days use-by': 'soon',
    'Four days best-before': 'later',
    'No date': 'none',
  }

  it('Inventory badges, Item details badges and groupReminders agree', async () => {
    vi.setSystemTime(clock)
    db.rows = rows

    renderAt(<InventoryPage />, '/inventory')
    await screen.findByRole('link', { name: /Passed use-by/ })
    const inventory = Object.fromEntries(
      rows.map((r) => {
        const card = screen.getByRole('link', { name: new RegExp(r.name) })
        return [r.name, within(card).getAllByText(LABEL).at(-1)?.textContent]
      }),
    )
    cleanup()

    const details: Record<string, string | undefined> = {}
    for (const r of rows) {
      renderDetails(r)
      await screen.findByRole('heading', { name: r.name })
      const { badge, date } = hero()
      details[r.name] = badge
      // The badge sits beside the date description computed for the same day.
      expect(date).toBe(describeDate(r.date_type, r.date, clock))
      cleanup()
    }

    const reminders = groupReminders(withUrgencyByRank(rows, clock), clock)
    const reminded = Object.fromEntries(
      reminders.groups.flatMap((g) => g.items.map((i) => [i.name, URGENCY_LABEL[g.urgency]])),
    )

    for (const r of rows) {
      const label = URGENCY_LABEL[expected[r.name]!]
      expect(inventory[r.name]).toBe(label)
      expect(details[r.name]).toBe(label)
      if (['passed', 'today', 'soon'].includes(expected[r.name]!))
        expect(reminded[r.name]).toBe(label)
      else expect(reminded[r.name]).toBeUndefined()
    }
    expect(reminders.undated).toBe(1)
  })
})
