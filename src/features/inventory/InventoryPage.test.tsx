import { act, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db, itemRow, localTime, renderAt } from '@/features/items/test-support'
import { InventoryPage } from './InventoryPage'

vi.mock('@/lib/supabase', async () =>
  (await import('@/features/items/test-support')).supabaseMock(),
)

/** The card (link) for an item, found by its name. */
const card = (name: string) => screen.getByRole('link', { name: new RegExp(name) })
const badge = (name: string) =>
  // The status pill follows the date text (both read "No date recorded" when undated).
  within(card(name))
    .getAllByText(/^(Date passed|Use today|Expiring soon|Not urgent|No date recorded)$/)
    .at(-1)?.textContent
const order = () =>
  screen.getAllByRole('link').map((a) => a.querySelector('.truncate')?.textContent)

beforeEach(() => {
  db.calls = []
  // Clock advances with real time so Query and findBy* run; setSystemTime still applies.
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => vi.useRealTimers())

describe('InventoryPage: urgency stays on the current local day', () => {
  it('moves badges and date text across local midnight without refetching', async () => {
    vi.setSystemTime(localTime(2026, 12, 9, 23, 59, 0))
    db.rows = [
      itemRow('Greek yogurt', 'use_by', '2026-12-10'),
      itemRow('Hummus', 'best_before', '2026-12-09'),
      itemRow('Pasta sauce', 'expiry', '2026-12-13'),
      itemRow('Oats', null, null),
    ]
    renderAt(<InventoryPage />, '/inventory')
    await screen.findByRole('link', { name: /Greek yogurt/ })

    expect(badge('Greek yogurt')).toBe('Expiring soon')
    expect(within(card('Greek yogurt')).getByText('Use by tomorrow')).toBeInTheDocument()
    expect(badge('Hummus')).toBe('Use today')
    expect(badge('Pasta sauce')).toBe('Not urgent')
    expect(badge('Oats')).toBe('No date recorded')

    act(() => vi.advanceTimersByTime(60_000))

    expect(badge('Greek yogurt')).toBe('Use today')
    expect(within(card('Greek yogurt')).getByText('Use by today')).toBeInTheDocument()
    expect(badge('Hummus')).toBe('Date passed')
    expect(
      within(card('Hummus')).getByText('Best-before date passed yesterday'),
    ).toBeInTheDocument()
    expect(badge('Pasta sauce')).toBe('Expiring soon')
    expect(within(card('Pasta sauce')).getByText('Expires in 3 days')).toBeInTheDocument()
    expect(badge('Oats')).toBe('No date recorded')

    // One request for the list; midnight re-derived urgency from the cache.
    expect(db.calls).toHaveLength(1)
  })

  it('re-sorts by labelled date at midnight from the same cached rows', async () => {
    vi.setSystemTime(localTime(2026, 12, 9, 23, 59, 0))
    db.rows = [
      // Not urgent today (4 days), Expiring soon tomorrow (3 days).
      itemRow('Cheese', 'best_before', '2026-12-13'),
      itemRow('Rice', 'expiry', '2027-06-01'),
      itemRow('Milk', 'use_by', '2026-12-10'),
      itemRow('Bread', null, null),
    ]
    renderAt(<InventoryPage />, '/inventory?sort=expiry')
    await screen.findByRole('link', { name: /Milk/ })
    expect(order()).toEqual(['Milk', 'Cheese', 'Rice', 'Bread'])
    expect(badge('Cheese')).toBe('Not urgent')

    act(() => vi.advanceTimersByTime(60_000))
    expect(order()).toEqual(['Milk', 'Cheese', 'Rice', 'Bread'])
    expect(badge('Milk')).toBe('Use today')
    expect(badge('Cheese')).toBe('Expiring soon')
    expect(db.calls).toHaveLength(1)
  })

  it('labels the sort option "Labelled date" and keeps the "expiry" URL value', async () => {
    vi.setSystemTime(localTime(2026, 12, 9, 12, 0))
    db.rows = [itemRow('Milk', 'use_by', '2026-12-10')]
    renderAt(<InventoryPage />, '/inventory?sort=expiry')
    await screen.findByRole('link', { name: /Milk/ })
    expect(screen.getByText('Labelled date')).toBeInTheDocument()
    expect(screen.queryByText('Expiry date')).not.toBeInTheDocument()
  })
})
