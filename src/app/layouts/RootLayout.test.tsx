import { act, render, screen } from '@testing-library/react'
import { createMemoryRouter, Link, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RootLayout } from './RootLayout'

// jsdom has no layout: `scrollTo` is replaced with one that only records the position.
const scrollTo = vi.fn((_x: number, y: number) => {
  vi.stubGlobal('scrollY', y)
})

beforeEach(() => {
  sessionStorage.clear()
  scrollTo.mockClear()
  vi.stubGlobal('scrollTo', scrollTo)
  vi.stubGlobal('scrollY', 0)
})
afterEach(() => vi.unstubAllGlobals())

const page = (path: string, title?: string) => ({
  path,
  element: <p>at {path}</p>,
  handle: { title },
})

function renderApp(start: string) {
  const router = createMemoryRouter(
    [
      {
        element: <RootLayout />,
        children: [
          page('/', 'Today'),
          page('/inventory', 'Inventory'),
          page('/items/:id', 'Item details'),
          page('/untitled'),
          {
            path: '/reminders',
            element: <Link to="/items/1">Hummus</Link>,
            handle: { title: 'Reminders' },
          },
        ],
      },
    ],
    { initialEntries: [start] },
  )
  render(<RouterProvider router={router} />)
  return router
}

const scrolledTo = (y: number) => vi.stubGlobal('scrollY', y)

describe('RootLayout document title', () => {
  it('names the page and updates on navigation, including Back', async () => {
    const router = renderApp('/reminders')
    expect(document.title).toBe('Reminders · LOOP')

    await act(() => router.navigate('/items/1'))
    expect(document.title).toBe('Item details · LOOP')

    await act(() => router.navigate(-1))
    expect(document.title).toBe('Reminders · LOOP')
  })

  it('falls back to LOOP when a route has no title', () => {
    renderApp('/untitled')
    expect(document.title).toBe('LOOP')
  })
})

describe('RootLayout scroll position', () => {
  it('opens an item at the top, then returns to the same place by the in-app back link', async () => {
    const router = renderApp('/reminders')
    scrolledTo(420)

    await act(async () => screen.getByRole('link', { name: 'Hummus' }).click())
    expect(router.state.location.pathname).toBe('/items/1')
    expect(window.scrollY).toBe(0)

    // The back link pushes a new history entry rather than going back.
    scrolledTo(90)
    await act(() => router.navigate('/reminders'))
    expect(window.scrollY).toBe(420)
  })

  it('returns to the same place by browser Back', async () => {
    const router = renderApp('/reminders')
    scrolledTo(420)
    await act(() => router.navigate('/items/1'))
    expect(window.scrollY).toBe(0)
    await act(() => router.navigate(-1))
    expect(window.scrollY).toBe(420)
  })

  it('opens screens that are not lists of items at the top every time', async () => {
    const router = renderApp('/')
    scrolledTo(300)
    await act(() => router.navigate('/untitled'))
    expect(window.scrollY).toBe(0)
    await act(() => router.navigate('/'))
    expect(window.scrollY).toBe(0)
  })

  it('does not jump to the top when Inventory search or filters change the URL', async () => {
    const router = renderApp('/inventory')
    scrolledTo(250)
    await act(() => router.navigate('/inventory?q=m', { replace: true }))
    expect(window.scrollY).toBe(250)
  })
})
