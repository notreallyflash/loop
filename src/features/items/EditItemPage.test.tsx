import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DATE_TYPE_HELP } from '@/lib/expiry'
import { queryKeys } from './api'
import { EditItemPage } from './EditItemPage'
import { db, itemRow, renderAt } from './test-support'

vi.mock('@/lib/supabase', async () => (await import('./test-support')).supabaseMock())

const milk = itemRow('Milk', 'use_by', '2026-12-10')
const renderEdit = () => renderAt(<EditItemPage />, `/items/${milk.id}/edit`, '/items/:id/edit')

beforeEach(() => {
  db.fail = false
  db.rows = [milk]
})

it('explains the item’s date type, with the same wording as Add, and follows a change', async () => {
  renderEdit()
  expect(await screen.findByText(DATE_TYPE_HELP.use_by)).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Best before'))
  expect(screen.getByText(DATE_TYPE_HELP.best_before)).toBeInTheDocument()
  expect(screen.queryByText(DATE_TYPE_HELP.use_by)).not.toBeInTheDocument()
})

describe('EditItemPage loading errors', () => {
  it('keeps what was typed when a background refresh fails, and recovers on retry', async () => {
    const { client } = renderEdit()
    const name = await screen.findByLabelText(/^Item name/)
    fireEvent.change(name, { target: { value: 'Oat milk' } })

    db.fail = true
    await act(() => client.refetchQueries({ queryKey: queryKeys.items }))
    expect(await screen.findByRole('alert')).toHaveTextContent('What you’ve typed is still here')
    // The very same field, not a new form.
    expect(screen.getByLabelText(/^Item name/)).toBe(name)
    expect(name).toHaveValue('Oat milk')

    db.fail = false
    fireEvent.click(screen.getByText('Try again'))
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(name).toHaveValue('Oat milk')
  })

  it('shows the full error only when the item never loaded, then recovers', async () => {
    db.fail = true
    renderEdit()
    expect(await screen.findByText('We couldn’t load this item')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Item name/)).not.toBeInTheDocument()

    db.fail = false
    fireEvent.click(screen.getByText('Try again'))
    expect(await screen.findByLabelText(/^Item name/)).toHaveValue('Milk')
  })
})
