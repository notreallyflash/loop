import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, it, vi } from 'vitest'
import { DATE_TYPE_HELP } from '@/lib/expiry'
import { AddItemPage } from './AddItemPage'

vi.mock('./api', () => ({
  useCategories: () => ({ data: [], isPending: false, isError: false }),
  useHousehold: () => ({ data: { id: 'h1' } }),
  useCreateItem: () => ({ mutateAsync: vi.fn() }),
}))

it('puts the form first, with the inactive scanner card after it', () => {
  render(
    <MemoryRouter>
      <AddItemPage />
    </MemoryRouter>,
  )
  const save = screen.getByRole('button', { name: 'Save to inventory' })
  const scanner = screen.getByText('Scan a product')
  expect(screen.getByText('Coming soon')).toBeInTheDocument()
  expect(save.compareDocumentPosition(scanner)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(screen.queryByRole('button', { name: /scan/i })).not.toBeInTheDocument()
})

it('explains the date type chosen', () => {
  render(
    <MemoryRouter>
      <AddItemPage />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByLabelText('Best before'))
  expect(screen.getByText(DATE_TYPE_HELP.best_before)).toBeInTheDocument()
})
