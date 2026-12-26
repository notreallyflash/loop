import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouteError } from './RouteError'

const SECRET = 'TypeError: cannot read secret_column of undefined'
let broken = true
function Fragile() {
  if (broken) throw new Error(SECRET)
  return <p>Working again</p>
}
function BrokenShell(): never {
  throw new Error(SECRET)
}

/** The same shape as the app: an outer full-page boundary, and an inner one inside the shell. */
function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      {
        errorElement: <RouteError fullPage />,
        children: [
          {
            element: (
              <>
                <nav>
                  <Link to="/fine">Fine</Link>
                </nav>
                <main>
                  <Outlet />
                </main>
              </>
            ),
            children: [
              {
                errorElement: <RouteError />,
                children: [
                  { path: '/fragile', element: <Fragile /> },
                  { path: '/fine', element: <p>All fine</p> },
                  { path: '*', element: <p>Not found page</p> },
                ],
              },
            ],
          },
          { element: <BrokenShell />, children: [{ path: '/shell', element: <p>page</p> }] },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  broken = true
  // React and React Router log the caught error, as they should.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('RouteError', () => {
  it('replaces a broken screen, keeping the navigation and hiding the technical cause', () => {
    renderAt('/fragile')
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(screen.getByRole('link', { name: 'Fine' })).toBeInTheDocument()
    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(document.body).not.toHaveTextContent(/TypeError|secret_column|\.tsx|at Fragile/)
  })

  it('recovers with "Try again", staying at the same address', async () => {
    const router = renderAt('/fragile?x=1')
    broken = false
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Working again')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(router.state.location.pathname + router.state.location.search).toBe('/fragile?x=1')
  })

  it('stays friendly when trying again fails too', async () => {
    renderAt('/fragile')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
  })

  it('clears when moving to another screen', async () => {
    const router = renderAt('/fragile')
    await act(() => router.navigate('/fine'))
    expect(screen.getByText('All fine')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('offers a fresh start from Today', () => {
    renderAt('/fragile')
    expect(screen.getByRole('link', { name: 'Go to Today' })).toHaveAttribute('href', '/')
  })

  it('covers the whole page when the shell itself fails', () => {
    renderAt('/shell')
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    expect(screen.getByRole('main')).toHaveTextContent('LOOP')
    expect(document.body).not.toHaveTextContent('secret_column')
  })

  it('leaves unknown addresses to the not-found page', () => {
    renderAt('/nowhere')
    expect(screen.getByText('Not found page')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
