import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemWithUrgency } from '@/features/items/api'
import { getUrgency, REMINDER_GUIDANCE } from '@/lib/expiry'
import { RemindersPage } from './RemindersPage'

// The page's data hook, replaced so each state can be set directly. No network or database.
const hooks = vi.hoisted(() => ({ items: {} as Record<string, unknown> }))
vi.mock('@/features/items/api', () => ({ useActiveItems: () => hooks.items }))

// Fixed local "today": 9 Dec 2026. Only Date is faked; timers run normally.
const NOW = new Date(2026, 11, 9, 10, 0)

/** An item as useActiveItems returns it, urgency computed from its date. */
const item = (name: string, date: string | null = '2026-12-09') =>
  ({
    id: `id-${name}`,
    name,
    urgency: getUrgency(date, NOW),
    date,
    date_type: date ? 'best_before' : null,
    storage: 'fridge',
    quantity: 1,
    unit: 'piece',
    added_at: new Date().toISOString(),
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

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/reminders']}>
      <RemindersPage />
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  hooks.items = loaded([])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('RemindersPage', () => {
  it('groups items by urgency, most urgent first, each linking to its details', () => {
    hooks.items = loaded([
      item('Yogurt', '2026-12-11'),
      item('Rice', '2027-06-01'),
      item('Hummus', '2026-12-08'),
      item('Spinach'),
    ])
    renderPage()

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Date passed: 1 item', 'Use today: 1 item', 'Expiring soon: 1 item'])
    expect(screen.getByText('3 items need your attention')).toBeInTheDocument()

    const passed = screen.getByRole('region', { name: /Date passed/ })
    expect(within(passed).getByRole('link', { name: /Hummus/ })).toHaveAttribute(
      'href',
      '/items/id-Hummus',
    )
    // "Not urgent" items never appear as reminders.
    expect(screen.queryByRole('link', { name: /Rice/ })).not.toBeInTheDocument()
  })

  it('says what to do next under each group heading, and only for groups shown', () => {
    hooks.items = loaded([
      item('Yogurt', '2026-12-11'),
      item('Hummus', '2026-12-08'),
      item('Spinach'),
    ])
    const { unmount } = renderPage()
    const region = (name: RegExp) => screen.getByRole('region', { name })
    expect(region(/Date passed/)).toHaveTextContent(REMINDER_GUIDANCE.passed)
    expect(region(/Use today/)).toHaveTextContent(REMINDER_GUIDANCE.today)
    expect(region(/Expiring soon/)).toHaveTextContent(REMINDER_GUIDANCE.soon)
    unmount()

    hooks.items = loaded([item('Spinach')])
    renderPage()
    expect(screen.getByText(REMINDER_GUIDANCE.today)).toBeInTheDocument()
    expect(screen.queryByText(REMINDER_GUIDANCE.passed)).not.toBeInTheDocument()
    expect(screen.queryByText(REMINDER_GUIDANCE.soon)).not.toBeInTheDocument()
  })

  it('makes the labelled date stand out over the other details', () => {
    hooks.items = loaded([item('Spinach')])
    renderPage()
    expect(screen.getByText('Best before today')).toHaveClass('text-label', 'text-charcoal')
  })

  it('says when nothing needs attention, and counts items with no date', () => {
    hooks.items = loaded([item('Rice', '2027-06-01'), item('Oats', null)])
    renderPage()

    expect(screen.getByText('Nothing needs attention')).toBeInTheDocument()
    expect(
      screen.getByText('No labelled dates have passed or fall within the next 3 days.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'No date recorded' })).toHaveTextContent(
      '1 item has no date recorded, so it isn’t included here.',
    )
  })

  // jsdom cannot measure widths (the 393px result is checked by screenshot). This pins the cause
  // of the old phone bug: a zero flex basis let the wrapping row squeeze the note to one word
  // per line instead of moving it under the badge.
  it('lets the no-date note wrap under its badge rather than shrink to nothing', () => {
    hooks.items = loaded([item('Spinach', '2026-12-09'), item('Oats', null)])
    renderPage()

    const note = screen.getByRole('complementary', { name: 'No date recorded' })
    expect(note).toHaveClass('flex', 'flex-wrap')
    const text = within(note).getByText(/has no date recorded/)
    expect(text).toHaveClass('grow', 'basis-48', 'min-w-0')
    expect(text).not.toHaveClass('flex-1')
    expect(within(note).getByRole('link', { name: /View inventory/ })).toHaveAttribute(
      'href',
      '/inventory',
    )
  })

  it('puts the 0, 1, 3 and 4 day boundaries in the right groups', () => {
    hooks.items = loaded([
      item('Four', '2026-12-13'),
      item('Three', '2026-12-12'),
      item('One', '2026-12-10'),
      item('Zero', '2026-12-09'),
      item('MinusOne', '2026-12-08'),
      item('Oats', null),
      item('Flour', null),
    ])
    renderPage()

    const names = (urgency: RegExp) =>
      within(screen.getByRole('region', { name: urgency }))
        .getAllByRole('link')
        .map((a) => a.getAttribute('href'))
    expect(names(/Date passed/)).toEqual(['/items/id-MinusOne'])
    expect(names(/Use today/)).toEqual(['/items/id-Zero'])
    expect(names(/Expiring soon/)).toEqual(['/items/id-One', '/items/id-Three'])
    expect(screen.queryByRole('link', { name: /^Four/ })).not.toBeInTheDocument()
    expect(screen.getByText('4 items need your attention')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'No date recorded' })).toHaveTextContent(
      '2 items have no date recorded, so they aren’t included here.',
    )
  })

  it('moves items on at local midnight even if they were fetched the day before', () => {
    // Urgency stored as of last night: Milk was "Use today", Labneh "Not urgent" (4 days).
    const stale = [
      { ...item('Milk', '2026-12-08'), urgency: 'today' },
      { ...item('Labneh', '2026-12-12'), urgency: 'later' },
    ] as ItemWithUrgency[]
    hooks.items = loaded(stale)
    renderPage()

    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Date passed: 1 item',
      'Expiring soon: 1 item',
    ])
    // The badge agrees with the date text on the same row.
    const milk = screen.getByRole('link', { name: /^Milk/ })
    expect(milk).toHaveTextContent('Date passed')
    expect(milk).toHaveTextContent('Best-before date passed yesterday')
  })

  it('invites adding items when the inventory is empty', () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'Add an item' })).toHaveAttribute('href', '/add')
  })

  it('shows a loading state', () => {
    hooks.items = loaded(undefined, { isPending: true })
    renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading reminders')
  })

  it('offers a retry when nothing could be loaded', () => {
    hooks.items = loaded(undefined, { isError: true })
    renderPage()
    expect(screen.getByText('We couldn’t load your reminders')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(hooks.items.refetch).toHaveBeenCalledOnce()
  })

  it('keeps loaded reminders when a refresh fails', () => {
    hooks.items = loaded([item('Spinach')], { isError: true })
    renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('couldn’t refresh your reminders')
    expect(screen.getByRole('link', { name: /Spinach/ })).toBeInTheDocument()
  })

  it('makes no claim of push notifications', () => {
    renderPage()
    expect(screen.getByText(/Shown here in the app only/)).toBeInTheDocument()
    expect(screen.queryByText(/push|notification/i)).not.toBeInTheDocument()
  })
})
