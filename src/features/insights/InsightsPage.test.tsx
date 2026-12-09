import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryItem } from './api'
import { InsightsPage } from './InsightsPage'

// The page's data hook, replaced so each state can be set directly. No network or database.
const hooks = vi.hoisted(() => ({ history: {} as Record<string, unknown> }))
vi.mock('./api', () => ({ useItemHistory: () => hooks.history }))

const daysAgo = (n: number) => new Date(2026, 11, 9 - n, 12).toISOString()
const entry = (
  name: string,
  status: 'used' | 'discarded',
  ago: number,
  purchase_price: number | null = null,
): HistoryItem => ({
  id: `id-${name}`,
  name,
  status,
  status_changed_at: daysAgo(ago),
  purchase_price,
})

const loaded = (data: HistoryItem[] | undefined, extra: Record<string, unknown> = {}) => ({
  data,
  isPending: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
  ...extra,
})

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/insights']}>
      <InsightsPage />
    </MemoryRouter>,
  )

const valueCard = () => screen.getByRole('region', { name: 'Recorded value of discarded items' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 9, 10))
  hooks.history = loaded([])
})
afterEach(() => vi.useRealTimers())

describe('InsightsPage', () => {
  const history = [
    entry('Milk', 'used', 1, 0.4),
    entry('Spinach', 'discarded', 2, 0.45),
    entry('Mint', 'discarded', 5),
    entry('Cream', 'discarded', 60, 0.55),
    entry('Eggs', 'used', 90),
  ]

  it('counts the last 30 days by default, with the date range stated', () => {
    hooks.history = loaded(history)
    renderPage()

    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('10 Nov 2026 to today')).toBeInTheDocument()
    const counts = screen.getByRole('region', { name: 'Used and discarded' })
    expect(within(counts).getByText('Used').nextSibling).toHaveTextContent('1')
    expect(within(counts).getByText('Discarded').nextSibling).toHaveTextContent('2')
    expect(counts).toHaveTextContent('1 of 3 items used (33%)')
  })

  it('sums only recorded prices and says how many discarded items have one', () => {
    hooks.history = loaded(history)
    renderPage()
    expect(valueCard()).toHaveTextContent('KWD 0.450')
    expect(valueCard()).toHaveTextContent('Price recorded for 1 of 2 discarded items.')
    expect(valueCard()).toHaveTextContent('Items without a price aren’t included.')
  })

  it('switches to all recorded history', () => {
    hooks.history = loaded(history)
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'All history' }))

    const counts = screen.getByRole('region', { name: 'Used and discarded' })
    expect(counts).toHaveTextContent('2 of 5 items used (40%)')
    expect(valueCard()).toHaveTextContent('KWD 1.000')
    expect(valueCard()).toHaveTextContent('Price recorded for 2 of 3 discarded items.')
  })

  it('never shows a value of zero for unpriced items', () => {
    hooks.history = loaded([entry('Mint', 'discarded', 1)])
    renderPage()
    expect(valueCard()).toHaveTextContent(
      'No purchase price was recorded for the 1 discarded item.',
    )
    expect(valueCard()).not.toHaveTextContent('KWD')
  })

  it('makes no savings or impact claims', () => {
    hooks.history = loaded(history)
    renderPage()
    expect(screen.queryByText(/sav(ed|ing)|impact|CO2|emission/i)).not.toBeInTheDocument()
  })

  it('names the recent list plainly and labels each price as recorded', () => {
    hooks.history = loaded(history)
    renderPage()
    expect(screen.getByRole('heading', { name: 'Recently used or discarded' })).toBeInTheDocument()
    expect(screen.queryByText(/recently closed/i)).not.toBeInTheDocument()

    // A used item's price is what was recorded, never a saving.
    const milk = screen.getByRole('link', { name: /Milk/ })
    expect(milk).toHaveTextContent('Recorded price: KWD 0.400')
    expect(milk).toHaveTextContent('Used')
    expect(screen.getByRole('link', { name: /Spinach/ })).toHaveTextContent(
      'Recorded price: KWD 0.450',
    )
    // Unpriced items say so, and are never shown as zero.
    const mint = screen.getByRole('link', { name: /Mint/ })
    expect(mint).toHaveTextContent('No price recorded')
    expect(mint).not.toHaveTextContent('KWD')

    expect(screen.queryByText(/\bpaid\b|saved|savings|value recovered/i)).not.toBeInTheDocument()
  })

  it('links recent history to item details', () => {
    hooks.history = loaded(history)
    renderPage()
    expect(screen.getByRole('link', { name: /Spinach/ })).toHaveAttribute(
      'href',
      '/items/id-Spinach',
    )
  })

  it('explains an empty period and offers all history', () => {
    hooks.history = loaded([entry('Eggs', 'used', 90)])
    renderPage()
    expect(screen.getByText('Nothing in this period')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'View all history' }))
    expect(screen.getByRole('region', { name: 'Used and discarded' })).toHaveTextContent(
      '1 of 1 item used',
    )
  })

  it('has a useful empty state with no history', () => {
    renderPage()
    expect(screen.getByText('No history yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open inventory' })).toHaveAttribute(
      'href',
      '/inventory',
    )
  })

  it('shows loading, and a retry when nothing could be loaded', () => {
    hooks.history = loaded(undefined, { isPending: true })
    const { unmount } = renderPage()
    expect(screen.getByRole('status')).toHaveTextContent('Loading insights')
    unmount()

    hooks.history = loaded(undefined, { isError: true })
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(hooks.history.refetch).toHaveBeenCalledOnce()
  })
})
