import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { groupReminders } from '@/features/reminders/group'
import { describeDate, URGENCY_LABEL, type Urgency } from '@/lib/expiry'
import { queryKeys, type Item } from './api'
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

describe('ItemDetailsPage: the way back after an action', () => {
  // jsdom has no modal dialogs: these only set the `open` attribute.
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close = function () {
      this.open = false
    }
  })

  /** Opens an item from `from`, then marks it. The mocked client answers; nothing is saved. */
  const markFrom = async (from: string | undefined, action: 'used' | 'discarded') => {
    vi.useRealTimers()
    const user = userEvent.setup()
    const item = itemRow('Hummus', 'use_by', '2026-12-08')
    db.rows = [item]
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter
          initialEntries={[{ pathname: `/items/${item.id}`, state: from ? { from } : null }]}
        >
          <Routes>
            <Route path="/items/:id" element={<ItemDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await user.click(await screen.findByRole('button', { name: `Mark as ${action}` }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: `Mark as ${action}` }))
    return within(await screen.findByRole('status')).getByRole('link', { name: /^Back to/ })
  }

  it.each([
    ['/reminders', '/reminders', 'Back to Reminders'],
    ['/', '/', 'Back to Today'],
    ['/insights', '/insights', 'Back to Insights'],
    ['/inventory?storage=fridge', '/inventory?storage=fridge', 'Back to inventory'],
    [undefined, '/inventory', 'Back to inventory'],
  ])('opened from %s, the notice links to %s', async (from, href, name) => {
    const link = await markFrom(from, 'used')
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAccessibleName(name)
  })

  it('does the same after discarding', async () => {
    expect(await markFrom('/reminders', 'discarded')).toHaveAttribute('href', '/reminders')
  })
})

// jsdom has no layout, so these check what produces it: page order (one column below 1024px) and
// the grid placement that puts the information back above the actions from 1024px.
describe('ItemDetailsPage: where the actions are', () => {
  const active = itemRow('Milk', 'use_by', '2026-12-10')
  const closed = itemRow('Labneh', 'use_by', '2026-12-01', {
    status: 'used',
    status_changed_at: '2026-12-02T10:00:00Z',
  })
  const open = async (item: Item) => {
    db.rows = [item]
    renderDetails(item)
    await screen.findByRole('heading', { name: item.name })
    return screen.getByRole('region', { name: 'Item information' })
  }
  const isBefore = (first: Element, second: Element) =>
    Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)
  const controls = () =>
    [...screen.getAllByRole('button'), ...screen.getAllByRole('link')]
      .sort((a, b) => (isBefore(a, b) ? -1 : 1))
      .map((el) => el.textContent)

  it('active: all three follow "What next?" and come before the information, in order', async () => {
    const info = await open(active)
    const actions = [
      screen.getByRole('button', { name: 'Mark as used' }),
      screen.getByRole('link', { name: 'Edit item' }),
      screen.getByRole('button', { name: 'Mark as discarded' }),
    ]
    const order = [screen.getByRole('heading', { name: 'What next?' }), ...actions, info]
    order.slice(1).forEach((el, i) => expect(isBefore(order[i]!, el)).toBe(true))
    // Reached by keyboard in the same order they appear.
    expect(controls()).toEqual(['Inventory', 'Mark as used', 'Edit item', 'Mark as discarded'])
  })

  it('closed: "Move back to inventory" follows the item and comes before the information', async () => {
    const info = await open(closed)
    const restore = screen.getByRole('button', { name: 'Move back to inventory' })
    expect(isBefore(screen.getByRole('heading', { name: 'Labneh' }), restore)).toBe(true)
    expect(isBefore(restore, info)).toBe(true)
    expect(screen.queryByRole('heading', { name: 'What next?' })).not.toBeInTheDocument()
    expect(controls()).toEqual(['Inventory', 'Move back to inventory'])
  })

  it.each([
    ['active', active, 'Mark as used'],
    ['closed', closed, 'Move back to inventory'],
  ] as const)('%s: desktop keeps the information above the actions', async (_, item, button) => {
    const info = (await open(item)).parentElement!
    const actions = screen.getByRole('button', { name: button }).parentElement!
    const grid = info.parentElement!
    expect(actions.parentElement).toBe(grid)
    expect(grid).toHaveClass('lg:grid-rows-[auto_1fr]', 'lg:gap-x-8', 'gap-6')
    expect(info).toHaveClass('lg:col-start-2', 'lg:row-start-1')
    expect(actions).toHaveClass('lg:col-start-2', 'lg:row-start-2')
    expect(grid.firstElementChild).toHaveClass('lg:col-start-1', 'lg:row-span-2')
    // The information holds nothing focusable, so showing it first on desktop leaves the
    // keyboard order matching the visual order.
    expect(info.querySelector('a, button, input, select, textarea, [tabindex]')).toBeNull()
  })
})

describe('ItemDetailsPage: loading errors', () => {
  const milk = itemRow('Milk', 'use_by', '2026-12-10')
  beforeEach(() => {
    vi.useRealTimers()
    db.fail = false
    db.rows = [milk]
  })
  afterEach(() => {
    db.fail = false
  })

  it('keeps the item on screen when a background refresh fails', async () => {
    const { client } = renderDetails(milk)
    await screen.findByRole('heading', { name: 'Milk' })

    db.fail = true
    await act(() => client.refetchQueries({ queryKey: queryKeys.items }))
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t refresh this item')
    expect(screen.getByRole('heading', { name: 'Milk' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark as used' })).toBeInTheDocument()

    db.fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await vi.waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  })

  it('shows the full error only when the item never loaded', async () => {
    db.fail = true
    renderDetails(milk)
    expect(await screen.findByText('We couldn’t load this item')).toBeInTheDocument()

    db.fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Milk' })).toBeInTheDocument()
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
