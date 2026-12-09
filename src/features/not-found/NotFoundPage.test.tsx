import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { NotFoundPage } from './NotFoundPage'

describe('NotFoundPage', () => {
  it('explains the page is missing and links back to Today and Inventory', () => {
    render(
      <MemoryRouter initialEntries={['/nowhere']}>
        <NotFoundPage />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'We couldn’t find that page',
    )
    expect(screen.getByRole('link', { name: 'Go to Today' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Open inventory' })).toHaveAttribute(
      'href',
      '/inventory',
    )
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument()
  })
})
