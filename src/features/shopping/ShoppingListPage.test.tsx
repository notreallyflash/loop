import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShoppingEntry } from './api'
import { ShoppingListPage } from './ShoppingListPage'

// The page's data hooks, replaced so each state can be set directly. No network or database.
const hooks = vi.hoisted(() => ({
  list: {} as Record<string, unknown>,
  addEntry: vi.fn(),
  clear: vi.fn(),
}))

vi.mock('./api', () => ({
  ENTRY_NAME_MAX: 120,
  useShoppingList: () => hooks.list,
  useAddShoppingEntry: () => ({ mutateAsync: hooks.addEntry, isPending: false }),
  useSetShoppingEntryChecked: () => ({ mutateAsync: vi.fn() }),
  useRemoveShoppingEntry: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useClearCompleted: () => hooks.clear,
}))

vi.mock('@/features/items/api', () => ({
  useActiveItems: () => ({ data: [] }),
  useHousehold: () => ({ data: { id: 'household-1' } }),
}))

const entry = (name: string, is_checked = false) =>
  ({
    id: name,
    name,
    is_checked,
    quantity: null,
    unit: null,
    created_at: '',
    category: null,
  }) as ShoppingEntry

const loaded = (data: ShoppingEntry[], extra: Record<string, unknown> = {}) => ({
  data,
  isPending: false,
  isError: false,
  isFetching: false,
  refetch: vi.fn(),
  ...extra,
})

const rows = () =>
  within(screen.getByRole('region', { name: /Your list/ }))
    .getAllByRole('listitem')
    .map((li) => li.textContent)

beforeEach(() => {
  hooks.addEntry.mockReset()
  hooks.clear.mockReset().mockResolvedValue({ removed: [], failed: [] })
  hooks.list = loaded([])
})

describe('ShoppingListPage: saved order (M3)', () => {
  it('keeps ticked entries in place, crossed out', () => {
    hooks.list = loaded([entry('Apples'), entry('Bread', true), entry('Carrots')])
    render(<ShoppingListPage />)

    expect(rows()).toEqual([
      expect.stringContaining('Apples'),
      expect.stringContaining('Bread'),
      expect.stringContaining('Carrots'),
    ])
    expect(screen.getByRole('checkbox', { name: /Bread/ })).toBeChecked()
    expect(screen.getByText('Bread')).toHaveClass('line-through')
    expect(screen.getByText('Apples')).not.toHaveClass('line-through')
  })
})

describe('ShoppingListPage: failed loads (L1)', () => {
  it('keeps a loaded list when a background refresh fails, with a way to retry', () => {
    hooks.list = loaded([entry('Apples'), entry('Bread')], { isError: true })
    render(<ShoppingListPage />)

    expect(rows()).toHaveLength(2)
    expect(screen.getByRole('alert')).toHaveTextContent(
      'We couldn’t refresh your list. It may be out of date.',
    )
    expect(screen.queryByText('We couldn’t load your list')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(hooks.list.refetch).toHaveBeenCalledOnce()
  })

  it('shows the full error state when nothing has loaded yet', () => {
    hooks.list = loaded([], { data: undefined, isError: true })
    render(<ShoppingListPage />)
    expect(screen.getByText('We couldn’t load your list')).toBeInTheDocument()
    expect(screen.queryByText(/couldn’t refresh/)).not.toBeInTheDocument()
  })
})

describe('ShoppingListPage: adding (L2, L4)', () => {
  const form = () => screen.getByRole('button', { name: 'Add' }).closest('form')!
  const type = (value: string) =>
    fireEvent.change(screen.getByLabelText('Add to your list'), { target: { value } })

  it('adds once when submitted twice before the page can re-render', async () => {
    let finish!: () => void
    hooks.addEntry.mockImplementation(() => new Promise<void>((r) => (finish = r)))
    render(<ShoppingListPage />)
    type('Bread')

    // Two submits in the same instant: a double click, or Enter pressed twice.
    act(() => {
      form().requestSubmit()
      form().requestSubmit()
    })
    expect(hooks.addEntry).toHaveBeenCalledOnce()
    expect(hooks.addEntry).toHaveBeenCalledWith({ householdId: 'household-1', name: 'Bread' })

    // Once that add has finished, the next one goes through.
    await act(async () => finish())
    type('Milk')
    act(() => form().requestSubmit())
    expect(hooks.addEntry).toHaveBeenCalledTimes(2)
  })

  it('allows another try after a failed add', async () => {
    hooks.addEntry.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<ShoppingListPage />)
    type('Bread')
    await act(async () => form().requestSubmit())
    expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t reach LOOP')

    hooks.addEntry.mockResolvedValueOnce({ id: 'new' })
    await act(async () => form().requestSubmit())
    expect(hooks.addEntry).toHaveBeenCalledTimes(2)
  })

  it('explains a refused add as an add, not as a missing entry', async () => {
    hooks.addEntry.mockRejectedValueOnce({ code: '42501' })
    render(<ShoppingListPage />)
    type('Bread')
    await act(async () => form().requestSubmit())
    expect(screen.getByRole('alert')).toHaveTextContent(
      'We couldn’t add this: you no longer have access to this list.',
    )
  })
})

describe('ShoppingListPage: clear completed (L3)', () => {
  it('clears exactly the ticked entries on screen', async () => {
    hooks.list = loaded([entry('Apples', true), entry('Bread'), entry('Carrots', true)])
    render(<ShoppingListPage />)
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Clear completed (2)' })),
    )
    expect(hooks.clear).toHaveBeenCalledExactlyOnceWith(['Apples', 'Carrots'])
  })

  it('explains a failed clear', async () => {
    hooks.clear.mockResolvedValueOnce({
      removed: [],
      failed: [{ id: 'Apples', error: new TypeError('Failed to fetch') }],
    })
    hooks.list = loaded([entry('Apples', true)])
    render(<ShoppingListPage />)
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Clear completed (1)' })),
    )
    expect(screen.getByRole('alert')).toHaveTextContent('We couldn’t reach LOOP')
  })

  it('is not offered when nothing is ticked', () => {
    hooks.list = loaded([entry('Apples'), entry('Bread')])
    render(<ShoppingListPage />)
    expect(screen.queryByRole('button', { name: /Clear completed/ })).not.toBeInTheDocument()
  })
})
