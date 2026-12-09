import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SIGN_OUT_FAILED } from '@/features/auth/useSignOut'
import { supabase } from '@/lib/supabase'
import { AppShell } from './AppShell'

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      signOut: vi.fn(async () => ({ error: null })),
      getSession: vi.fn(async () => ({ data: { session: { user: {} } }, error: null })),
    },
  },
}))
vi.mock('@/features/auth/auth-context', () => ({
  useAuth: () => ({
    loading: false,
    session: { user: { email: 'demo@example.com', user_metadata: { display_name: 'Faheem' } } },
  }),
}))

/*
 * jsdom applies no CSS, so both layouts render at once: the sidebar (first "Primary" nav,
 * desktop), the mobile top bar ("More") and the bottom bar (second "Primary" nav, mobile).
 */
function renderAt(path: string) {
  const router = createMemoryRouter(
    [{ element: <AppShell />, children: [{ path: '*', element: <p>page</p> }] }],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
  const [sidebarNav, bottomBar] = screen.getAllByRole('navigation', { name: 'Primary' })
  return {
    bottomBar: bottomBar!,
    sidebarNav: sidebarNav!,
    topBar: screen.getByRole('navigation', { name: 'More' }),
    sidebar: screen.getByRole('complementary'),
  }
}

const hrefs = (el: HTMLElement) =>
  within(el)
    .getAllByRole('link')
    .map((a) => a.getAttribute('href'))

describe('AppShell navigation', () => {
  it('keeps the four Figma tabs in the mobile bottom bar', () => {
    const { bottomBar } = renderAt('/')
    expect(
      within(bottomBar)
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Today', 'Inventory', 'Add', 'Insights'])
  })

  it('reaches the same screens on mobile and desktop', () => {
    const { bottomBar, topBar, sidebar } = renderAt('/')
    const mobile = [...hrefs(bottomBar), ...hrefs(topBar)].sort()
    const desktop = hrefs(sidebar)
      .filter((h) => h !== '/') // the sidebar's wordmark home link duplicates Today
      .concat('/')
      .sort()
    expect(mobile).toEqual(
      ['/', '/inventory', '/add', '/insights', '/shopping', '/reminders', '/account'].sort(),
    )
    expect(desktop).toEqual(mobile)
  })

  it('names the icon-only top bar links', () => {
    const { topBar } = renderAt('/')
    for (const name of ['Shopping list', 'Reminders', 'Account'])
      expect(within(topBar).getByRole('link', { name })).toBeInTheDocument()
  })

  it('marks Today current only on the home page', () => {
    const home = renderAt('/')
    expect(within(home.bottomBar).getByRole('link', { name: 'Today' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('marks the matching destination current in every nav', () => {
    const { bottomBar, sidebarNav, topBar } = renderAt('/inventory')
    expect(within(bottomBar).getByRole('link', { name: 'Today' })).not.toHaveAttribute(
      'aria-current',
    )
    expect(within(bottomBar).getByRole('link', { name: 'Inventory' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(sidebarNav).getByRole('link', { name: 'Inventory' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(topBar).getByRole('link', { name: 'Reminders' })).not.toHaveAttribute(
      'aria-current',
    )
  })

  it('marks Reminders and Shopping list current on their pages', () => {
    const r = renderAt('/reminders')
    expect(within(r.topBar).getByRole('link', { name: 'Reminders' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(r.sidebarNav).getByRole('link', { name: 'Reminders' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('links to Account from the desktop sidebar', () => {
    const { sidebar } = renderAt('/account')
    expect(within(sidebar).getByRole('link', { name: /Account/ })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(sidebar).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })
})

describe('AppShell sign-out', () => {
  beforeEach(() => vi.mocked(supabase.auth.signOut).mockClear())

  it('signs out of this device only, through the shared sign-out', async () => {
    const { sidebar } = renderAt('/')
    await userEvent.click(within(sidebar).getByRole('button', { name: 'Sign out' }))
    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1)
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(within(sidebar).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says so when sign-out fails and this device is still signed in', async () => {
    vi.mocked(supabase.auth.signOut).mockResolvedValueOnce({
      error: new Error('network down'),
    } as never)
    const { sidebar } = renderAt('/')
    await userEvent.click(within(sidebar).getByRole('button', { name: 'Sign out' }))
    expect(await within(sidebar).findByRole('alert')).toHaveTextContent(SIGN_OUT_FAILED)
    expect(within(sidebar).getByRole('button', { name: 'Sign out' })).toBeEnabled()
  })
})
