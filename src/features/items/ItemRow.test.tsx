import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getUrgency } from '@/lib/expiry'
import type { ItemWithUrgency } from './api'
import { ItemRow } from './ItemRow'
import { itemRow, localTime } from './test-support'

const NOW = localTime(2026, 12, 9, 10)

const withUrgency = (...args: Parameters<typeof itemRow>): ItemWithUrgency => {
  const row = itemRow(...args)
  return { ...row, urgency: getUrgency(row.date, NOW) } as ItemWithUrgency
}

const condiment = withUrgency('Hummus', 'use_by', '2026-12-07', {
  storage: 'fridge',
  quantity: 1,
  unit: 'tub',
  category: { name: 'Condiments', icon: 'jar' } as ItemWithUrgency['category'],
  added_at: '2026-12-07T09:00:00Z',
})

const renderRow = (item: ItemWithUrgency, variant?: 'full' | 'compact') =>
  render(
    <MemoryRouter>
      <ItemRow item={item} variant={variant} />
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('ItemRow (Inventory, full)', () => {
  it('keeps every detail: name, category, storage, quantity, labelled date, status and added', () => {
    renderRow(condiment)
    const row = screen.getByRole('link', { name: /^Hummus/ })
    for (const text of [
      'Hummus',
      'Condiments',
      'Fridge',
      '1 tub',
      'Use-by date passed 2 days ago',
      'Date passed',
    ]) {
      expect(row).toHaveTextContent(text)
    }
    expect(row).toHaveTextContent(/Added .+ ago/)
  })

  // jsdom has no layout engine, so the 393px result itself is checked in Playwright screenshots.
  // This pins the structure that produces it: on phones the status and "Added" share a line
  // under the text (grid row 2, text column); from `sm` they return to a column beside it.
  it('puts status and "Added" under the text on phones and beside it from sm', () => {
    renderRow(condiment)
    const row = screen.getByRole('link', { name: /^Hummus/ })
    const group = within(row).getByText(/Added .+ ago/).parentElement!
    expect(group).toHaveTextContent('Date passed')
    expect(group).toHaveClass('col-start-2', 'row-start-2', 'flex-wrap', 'items-center')
    expect(group).toHaveClass('sm:col-start-3', 'sm:row-start-1', 'sm:flex-col', 'sm:items-end')
    expect(group.parentElement).toHaveClass('grid', 'grid-cols-[2rem_minmax(0,1fr)_auto]')
  })
})

describe('ItemRow labelled date emphasis (Reminders)', () => {
  const date = () => screen.getByText('Use-by date passed 2 days ago')
  const meta = () => screen.getByText('Fridge').parentElement!.parentElement!

  it('keeps the date quieter than the details by default', () => {
    renderRow(condiment)
    expect(date()).toHaveClass('text-xs', 'text-muted')
    expect(meta()).toHaveClass('text-label', 'text-charcoal')
  })

  it('swaps that when asked, keeping the badge', () => {
    render(
      <MemoryRouter>
        <ItemRow item={condiment} emphasizeDate />
      </MemoryRouter>,
    )
    expect(date()).toHaveClass('text-label', 'font-semibold', 'text-charcoal')
    expect(date()).not.toHaveClass('text-muted')
    expect(meta()).toHaveClass('text-xs', 'text-muted')
    expect(screen.getByText('Date passed')).toHaveClass('bg-status-passed')
  })
})

describe('ItemRow (Today, compact)', () => {
  it('keeps the compact side-by-side row, without quantity or added date', () => {
    renderRow(condiment, 'compact')
    const row = screen.getByRole('link', { name: /^Hummus/ })
    expect(row).toHaveClass('flex')
    expect(row).not.toHaveClass('grid')
    expect(row).toHaveTextContent('Date passed')
    expect(row).not.toHaveTextContent('1 tub')
    expect(row).not.toHaveTextContent(/Added/)
  })
})
