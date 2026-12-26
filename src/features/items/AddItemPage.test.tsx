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

it('follows UI-03: the inactive scanner card, then "Or add manually", then the form', () => {
  render(
    <MemoryRouter>
      <AddItemPage />
    </MemoryRouter>,
  )
  const scanner = screen.getByText('Scan a product')
  const manually = screen.getByText('Or add manually')
  const name = screen.getByLabelText(/^Item name/)
  const save = screen.getByRole('button', { name: 'Save to inventory' })
  expect(scanner.compareDocumentPosition(manually)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(manually.compareDocumentPosition(name)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  expect(name.compareDocumentPosition(save)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  // Deferred (product decision 7): shown as coming, never as something to press or focus.
  expect(screen.getByText('Coming soon')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /scan/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /scan/i })).not.toBeInTheDocument()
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
