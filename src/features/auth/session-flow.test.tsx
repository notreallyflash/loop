import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/features/items/api'
import { AccountPage } from './AccountPage'
import { AuthProvider } from './AuthProvider'
import { RedirectIfAuthed, RequireAuth } from './RequireAuth'
import { SIGN_OUT_FAILED } from './useSignOut'

/*
 * The whole sign-out flow with the real AuthProvider, RequireAuth, AccountPage and query cache,
 * over a fake Supabase client that behaves like auth-js 2.120's `local` sign-out: the stored
 * session is removed and SIGNED_OUT fires. This proves the app's side (scope sent, state cleared,
 * redirect, no cached data across users). It cannot prove what the Auth server does with other
 * devices' sessions: that needs a live instance (see demo-journey.spec.ts).
 */
type Listener = (event: AuthChangeEvent, session: Session | null) => void

const fake = vi.hoisted(() => ({
  stored: null as Session | null,
  listeners: new Set<Listener>(),
  households: new Map<string, string>(),
  /** When set, the next household fetch waits for this promise. */
  hold: null as Promise<void> | null,
  /** Sign-out fails before this device's session is removed (still signed in). */
  signOutError: null as Error | null,
  /** This device is signed out, then the server revocation request fails. */
  revokeError: null as Error | null,
}))

function emit(event: AuthChangeEvent, session: Session | null) {
  for (const listener of fake.listeners) listener(event, session)
}

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: fake.stored }, error: null })),
      onAuthStateChange: vi.fn((listener: Listener) => {
        fake.listeners.add(listener)
        return { data: { subscription: { unsubscribe: () => fake.listeners.delete(listener) } } }
      }),
      signOut: vi.fn(async (options?: { scope?: string }) => {
        if (fake.signOutError) return { error: fake.signOutError }
        if (fake.revokeError) {
          // auth-js `local` with the server unreachable: this device is signed out first, then
          // the revocation request fails and its error is returned.
          fake.stored = null
          emit('SIGNED_OUT', null)
          return { error: fake.revokeError }
        }
        // auth-js `local`: remove this device's session first, then fire SIGNED_OUT.
        fake.stored = null
        emit('SIGNED_OUT', null)
        void options
        return { error: null }
      }),
    },
    from: vi.fn(() => ({
      select: () => ({
        single: async () => {
          const userId = fake.stored?.user.id
          if (fake.hold) await fake.hold
          const name = userId ? fake.households.get(userId) : undefined
          if (!name) return { data: null, error: new Error('not signed in') }
          return {
            data: { display_name: userId, household: { id: userId, name, currency: 'KWD' } },
            error: null,
          }
        },
      }),
    })),
  },
}))

const { supabase } = await import('@/lib/supabase')

const session = (id: string) =>
  ({ access_token: `token-${id}`, user: { id, email: `${id}@example.com` } }) as unknown as Session

function renderApp(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { element: <RedirectIfAuthed />, children: [{ path: '/login', element: <p>Login page</p> }] },
      {
        element: <RequireAuth />,
        children: [
          { path: '/', element: <p>Today page</p> },
          { path: '/account', element: <AccountPage /> },
          { path: '/inventory', element: <p>Inventory page</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  const view = render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return { ...view, router, queryClient }
}

beforeEach(() => {
  fake.stored = session('alice')
  fake.listeners.clear()
  fake.households = new Map([
    ['alice', 'Alice household'],
    ['bilal', 'Bilal household'],
  ])
  fake.hold = null
  fake.signOutError = null
  fake.revokeError = null
  vi.mocked(supabase.auth.signOut).mockClear()
})
afterEach(() => vi.restoreAllMocks())

describe('sign-out flow', () => {
  it('signs out of this device only, clears cached data and goes to /login', async () => {
    const { router, queryClient } = renderApp('/account')
    expect(await screen.findByText('Alice household')).toBeInTheDocument()
    expect(queryClient.getQueryData(queryKeys.household)).toBeDefined()

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(supabase.auth.signOut).toHaveBeenCalledTimes(1)
    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(queryClient.getQueryData(queryKeys.household)).toBeUndefined()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
  })

  it('keeps protected pages behind /login after sign-out', async () => {
    const { router } = renderApp('/account')
    await screen.findByText('Alice household')
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByText('Login page')

    for (const path of ['/', '/inventory', '/account']) {
      await act(() => router.navigate(path))
      expect(router.state.location.pathname).toBe('/login')
    }
  })

  it('stays signed out after a reload (a fresh app with no stored session)', async () => {
    const first = renderApp('/account')
    await screen.findByText('Alice household')
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByText('Login page')
    first.unmount()

    const second = renderApp('/account')
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(second.router.state.location.pathname).toBe('/login')
    expect(screen.queryByText('Alice household')).not.toBeInTheDocument()
  })

  it('never shows the previous user’s household to the next user', async () => {
    const { router, queryClient } = renderApp('/account')
    await screen.findByText('Alice household')
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await screen.findByText('Login page')

    // Bilal signs in on the same device; his household is slow to arrive.
    let release!: () => void
    fake.hold = new Promise<void>((resolve) => (release = resolve))
    fake.stored = session('bilal')
    act(() => emit('SIGNED_IN', fake.stored))
    await act(() => router.navigate('/account'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/account'))

    // While Bilal's data loads, nothing of Alice's is in the cache or on screen.
    expect(screen.getAllByText('…').length).toBeGreaterThan(0)
    expect(screen.queryByText('Alice household')).not.toBeInTheDocument()
    expect(queryClient.getQueryData(queryKeys.household)).toBeUndefined()

    release()
    expect(await screen.findByText('Bilal household')).toBeInTheDocument()
    expect(screen.queryByText('Alice household')).not.toBeInTheDocument()
  })

  it('clears the cache when the user changes even without a SIGNED_OUT in between', async () => {
    const { queryClient } = renderApp('/account')
    await screen.findByText('Alice household')
    fake.stored = session('bilal')
    act(() => emit('SIGNED_IN', fake.stored))
    await waitFor(() =>
      expect(queryClient.getQueryData<{ name: string }>(queryKeys.household)?.name).not.toBe(
        'Alice household',
      ),
    )
    expect(await screen.findByText('Bilal household')).toBeInTheDocument()
  })

  it('keeps the cache when Supabase re-announces the same user', async () => {
    const { queryClient } = renderApp('/account')
    await screen.findByText('Alice household')
    act(() => emit('SIGNED_IN', fake.stored))
    act(() => emit('TOKEN_REFRESHED', fake.stored))
    expect(queryClient.getQueryData<{ name: string }>(queryKeys.household)?.name).toBe(
      'Alice household',
    )
  })

  it('signs this device out even when the server cannot be reached, with no stale data', async () => {
    fake.revokeError = new Error('Failed to fetch')
    const { router, queryClient } = renderApp('/account')
    await screen.findByText('Alice household')

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(await screen.findByText('Login page')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(screen.queryByText('Alice household')).not.toBeInTheDocument()
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    // Nothing claims the server revoked the session, and no error asks the user to retry a
    // sign-out that already happened on this device.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows an error and stays signed in when this device could not be signed out', async () => {
    fake.signOutError = new Error('Acquiring the auth lock timed out')
    const { router, queryClient } = renderApp('/account')
    await screen.findByText('Alice household')

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(SIGN_OUT_FAILED)
    expect(router.state.location.pathname).toBe('/account')
    expect(screen.getByText('Alice household')).toBeInTheDocument()
    expect(queryClient.getQueryData(queryKeys.household)).toBeDefined()
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled()
  })
})
