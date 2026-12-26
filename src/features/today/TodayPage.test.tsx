import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemWithUrgency } from '@/features/items/api'
import { RemindersPage } from '@/features/reminders/RemindersPage'
import { getUrgency } from '@/lib/expiry'
import { TodayPage } from './TodayPage'

// The page's data hooks, replaced so each state can be set directly. No network or database.
const hooks = vi.hoisted(() => ({ items: {} as Record<string, unknown> }))
vi.mock('@/features/items/api', () => ({
  useActiveItems: () => hooks.items,
  useHousehold: () => ({ isPending: false, data: { displayName: 'Faheem' } }),
}))

// Fixed local "today": 9 Dec 2026, mid-morning. Only Date is faked; timers run normally.
const NOW = new Date(2026, 11, 9, 10, 0)

/** An item as useActiveItems returns it: urgency computed from its date (on `fetchedOn`). */
const item = (name: string, date: string | null, fetchedOn: Date = NOW) =>
  ({
    id: `id-${name}`,
    name,
    urgency: getUrgency(date, fetchedOn),
    date,
    date_type: date ? 'use_by' : null,
    storage: 'fridge',
    quantity: 1,
    unit: 'piece',
    added_at: '2026-12-01T09:00:00Z',
    category: null,
  }) as ItemWithUrgency

const loaded = (data: ItemWithUrgency[] | undefined, extra: Record<string, unknown> = {}) => ({
  data,
  isPending: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
  ...extra,
})

const renderPage = (page = <TodayPage />) => render(<MemoryRouter>{page}</MemoryRouter>)

/** Item ids in the order their rows appear, from each row's details link. */
const rowIds = (container: HTMLElement = document.body) =>
  within(container)
    .getAllByRole('listitem')
    .map((li) => within(li).getByRole('link').getAttribute('href')!.replace('/items/', ''))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  hooks.items = loaded([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('TodayPage', () => {
  it('summarises attention without naming a date type, linking to Reminders', () => {
    hooks.items = loaded([
      item('Hummus', '2026-12-08'),
      item('Spinach', '2026-12-09'),
      item('Rice', '2027-06-01'),
    ])
    renderPage()

    expect(screen.getByRole('heading', { name: 'What needs your attention?' })).toBeInTheDocument()
    const hero = screen.getByRole('link', { name: /2 items need your attention/ })
    expect(hero).toHaveAttribute('href', '/reminders')
    expect(hero).toHaveTextContent('Date passed 1, Use today 1')
    expect(hero).toHaveTextContent(/Review all$/)
    expect(hero).not.toHaveTextContent('Expiring soon') // none, so not listed
    expect(hero).not.toHaveTextContent(/expire|use by|best before/i)
    expect(screen.getByRole('link', { name: /^Spinach/ })).toHaveAttribute(
      'href',
      '/items/id-Spinach',
    )
    expect(screen.queryByRole('link', { name: /^Rice/ })).not.toBeInTheDocument()
  })

  it('says "attention" once in the heading and once in the count, not again as a label', () => {
    hooks.items = loaded([item('Hummus', '2026-12-08'), item('Spinach', '2026-12-09')])
    renderPage()

    const hero = screen.getByRole('link', { name: /2 items need your attention/ })
    expect(within(hero).getByText('Your day')).toBeInTheDocument()
    expect(hero).not.toHaveTextContent(/needs attention/i)
    // Heading + count: the hero's eyebrow no longer repeats the word.
    expect(document.body.textContent!.match(/attention/gi)).toHaveLength(2)
  })

  it('heads the list "Check first", which is right even for a date that has passed', () => {
    hooks.items = loaded([item('Hummus', '2026-12-07')])
    renderPage()
    expect(screen.getByRole('heading', { name: 'Check first' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Hummus/ })).toHaveTextContent('Date passed')
    expect(document.body).not.toHaveTextContent(/use first/i)
  })

  it('keeps loaded items when a background refresh fails', () => {
    hooks.items = loaded([item('Spinach', '2026-12-09')], { isError: true })
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('couldn’t refresh your items')
    expect(rowIds()).toEqual(['id-Spinach'])
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(hooks.items.refetch).toHaveBeenCalledOnce()
  })

  it('uses singular wording for one item', () => {
    hooks.items = loaded([item('Spinach', '2026-12-10')])
    renderPage()
    const hero = screen.getByRole('link', { name: /1 item needs your attention/ })
    expect(hero).toHaveTextContent('Expiring soon 1')
    expect(hero).toHaveTextContent(/Review$/)
    expect(hero).toHaveAttribute('href', '/reminders')
  })

  it('shows the count large, and a breakdown that adds up to it', () => {
    hooks.items = loaded([
      ...['A', 'B', 'C', 'D'].map((n) => item(n, '2026-12-07')),
      ...['E', 'F'].map((n) => item(n, '2026-12-09')),
      ...['G', 'H', 'I', 'J'].map((n) => item(n, '2026-12-11')),
      item('Oats', null),
      item('Rice', '2027-06-01'),
    ])
    renderPage()
    const hero = screen.getByRole('link', { name: /10 items need your attention/ })
    expect(within(hero).getByText('10')).toHaveClass('text-display')
    expect(hero).toHaveTextContent('Date passed 4, Use today 2, Expiring soon 4')
    // List items are rows of food: the breakdown must not add any.
    expect(within(hero).queryAllByRole('listitem')).toEqual([])
  })

  it('does not let a backlog of passed dates hide what is due today', () => {
    hooks.items = loaded([
      ...['P1', 'P2', 'P3', 'P4'].map((n) => item(n, '2026-12-07')),
      item('T1', '2026-12-09'),
      item('S1', '2026-12-10'),
    ])
    renderPage()
    expect(rowIds()).toEqual(['id-P1', 'id-P2', 'id-T1', 'id-S1'])
    expect(screen.getByRole('link', { name: /All 6 reminders/ })).toBeInTheDocument()
  })

  it.each([
    ['2026-12-08', true], // −1: Date passed
    ['2026-12-09', true], // 0: Use today
    ['2026-12-10', true], // 1: Expiring soon
    ['2026-12-12', true], // 3: Expiring soon
    ['2026-12-13', false], // 4: Not urgent
    [null, false], // No date recorded
  ] as const)('a %s date needs attention: %s', (date, needed) => {
    hooks.items = loaded([item('Milk', date)])
    renderPage()
    if (needed) {
      expect(screen.getByRole('link', { name: /1 item needs your attention/ })).toBeInTheDocument()
      expect(rowIds()).toEqual(['id-Milk'])
    } else {
      expect(screen.getByText('Nothing needs attention')).toBeInTheDocument()
      expect(screen.getByText('All clear')).toBeInTheDocument()
    }
  })

  it('uses today’s date even when the items were fetched before midnight', () => {
    const lastNight = new Date(2026, 11, 8, 23, 59)
    // Fetched last night: Yogurt (13 Dec) was 5 days away, so "Not urgent". Today it is 4 days
    // away, still "Not urgent"; Labneh (12 Dec) was 4 days away and is now 3, so it counts.
    hooks.items = loaded([
      item('Yogurt', '2026-12-13', lastNight),
      item('Labneh', '2026-12-12', lastNight),
    ])
    renderPage()
    expect(screen.getByRole('link', { name: /1 item needs your attention/ })).toBeInTheDocument()
    expect(rowIds()).toEqual(['id-Labneh'])
    expect(screen.getByRole('link', { name: /^Labneh/ })).toHaveTextContent('Expiring soon')
  })

  it('shows at most four items and links to all reminders when there are more', () => {
    hooks.items = loaded(['A', 'B', 'C', 'D', 'E'].map((n) => item(n, '2026-12-11')))
    renderPage()
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByRole('link', { name: /All 5 reminders/ })).toHaveAttribute(
      'href',
      '/reminders',
    )
  })

  it('says nothing needs attention when all dates are comfortably ahead', () => {
    hooks.items = loaded([item('Rice', '2027-06-01')])
    renderPage()
    expect(screen.getByText('Nothing needs attention')).toBeInTheDocument()
    expect(
      screen.getByText('No labelled dates have passed or fall within the next 3 days.'),
    ).toBeInTheDocument()
    expect(screen.getByText('All clear')).toBeInTheDocument()
    const hero = screen.getByRole('link', { name: /Nothing needs attention.*View inventory$/ })
    expect(hero).toHaveAttribute('href', '/inventory')
    expect(within(hero).queryByText('0')).not.toBeInTheDocument()
  })

  it('says the same when no item has a date', () => {
    hooks.items = loaded([item('Oats', null)])
    renderPage()
    expect(
      screen.getByRole('link', { name: /Nothing needs attention.*View inventory$/ }),
    ).toBeInTheDocument()
    expect(screen.getByText('All clear')).toBeInTheDocument()
  })

  it('invites adding items when the inventory is empty', () => {
    renderPage()
    expect(screen.getByText('Nothing needs attention')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add an item' })).toHaveAttribute('href', '/add')
    // The hero leads nowhere useful yet, so it isn't a link.
    expect(screen.getByText('Nothing needs attention').closest('a')).toBeNull()
  })

  it('shows a loading state', () => {
    hooks.items = loaded(undefined, { isPending: true })
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading your items')
  })

  it('offers a retry when items could not be loaded', () => {
    hooks.items = loaded(undefined, { isError: true })
    renderPage()
    expect(screen.getByText('We couldn’t load your items')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(hooks.items.refetch).toHaveBeenCalledOnce()
  })
})

describe('Today and Reminders agree', () => {
  // One of each case, out of order, three of them fetched last night (stale urgency).
  const lastNight = new Date(2026, 11, 8, 23, 59)
  const set = [
    item('Rice', '2027-06-01'),
    item('Oats', null),
    item('Yogurt', '2026-12-12', lastNight),
    item('Bread', '2026-12-13'),
    item('Spinach', '2026-12-09', lastNight),
    item('Hummus', '2026-12-08'),
    item('Labneh', '2026-12-10'),
    item('Cheese', '2026-12-08', lastNight),
  ]

  it('shows the same count, the same items and the same order', () => {
    hooks.items = loaded(set)

    renderPage(<RemindersPage />)
    const reminderIds = rowIds()
    const reminderCount = screen.getByText(/items? needs? your attention/).textContent
    const groups = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    cleanup()

    renderPage()
    const todayCount = screen.getByRole('link', { name: /needs? your attention/ })
    const todayIds = rowIds()

    expect(reminderIds).toEqual(['id-Cheese', 'id-Hummus', 'id-Spinach', 'id-Labneh', 'id-Yogurt'])
    expect(groups).toEqual(['Date passed: 2 items', 'Use today: 1 item', 'Expiring soon: 2 items'])
    expect(reminderCount).toBe('5 items need your attention')
    expect(todayCount).toHaveTextContent(reminderCount!)
    // With only two dates passed, Today lists the first four of the same list, in the same order.
    expect(todayIds).toEqual(reminderIds.slice(0, 4))
  })

  it('Reminders still lists every passed item when Today shows only two', () => {
    hooks.items = loaded([
      ...['P1', 'P2', 'P3', 'P4'].map((n) => item(n, '2026-12-07')),
      ...['S1', 'S2'].map((n) => item(n, '2026-12-11')),
    ])

    renderPage(<RemindersPage />)
    const reminderIds = rowIds()
    cleanup()

    renderPage()
    expect(reminderIds).toEqual(['id-P1', 'id-P2', 'id-P3', 'id-P4', 'id-S1', 'id-S2'])
    expect(rowIds()).toEqual(['id-P1', 'id-P2', 'id-S1', 'id-S2'])
  })
})
