import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { onlineManager, QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InventoryPage } from '@/features/inventory/InventoryPage'
import { ItemDetailsPage } from '@/features/items/ItemDetailsPage'
import { db, itemRow } from '@/features/items/test-support'
import { createQueryClient } from './query-client'

vi.mock('@/lib/supabase', async () =>
  (await import('@/features/items/test-support')).supabaseMock(),
)

/*
 * The browser says it has no network, but the mocked backend still answers (or fails): what a
 * dropped Wi-Fi connection looks like when the backend is on this machine. These use the app's
 * real client settings.
 */
const milk = itemRow('Milk', 'use_by', '2026-12-10')
const saves = () => db.calls.filter((chain) => chain.some((call) => call.startsWith('update(')))

let client: QueryClient

const setNetwork = (online: boolean) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
  window.dispatchEvent(new Event(online ? 'online' : 'offline'))
}

const open = (page: ReactElement, path: string, route: string) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={page} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
const openInventory = () => open(<InventoryPage />, '/inventory', '/inventory')

const goOffline = () => {
  setNetwork(false)
  // The premise: without this, every test would pass whatever the settings are.
  expect(navigator.onLine).toBe(false)
  expect(onlineManager.isOnline()).toBe(false)
}

/**
 * Opens the item while online, then goes offline and confirms "Mark as used", so these test the
 * save alone. Returns the confirmation dialog.
 */
const markAsUsedOffline = async ({ fail = false } = {}) => {
  open(<ItemDetailsPage />, `/items/${milk.id}`, '/items/:id')
  fireEvent.click(await screen.findByRole('button', { name: 'Mark as used' }))
  goOffline()
  db.fail = fail
  const dialog = screen.getByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as used' }))
  return dialog
}

beforeEach(() => {
  // jsdom has no modal dialogs: these only set the `open` attribute.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  db.rows = [milk]
  db.calls = []
  db.fail = false
  client = createQueryClient()
  client.mount() // listens for the browser's online/offline events
})

afterEach(() => {
  setNetwork(true)
  client.unmount()
  client.clear()
  vi.restoreAllMocks()
})

describe('client settings (reviewed 2026-12-26, see docs/product-decisions.md)', () => {
  it('sends reads and saves whatever the browser reports, and never queues a save', () => {
    const { queries, mutations } = createQueryClient().getDefaultOptions()
    expect(queries?.networkMode).toBe('always')
    expect(mutations?.networkMode).toBe('always')
    // A save that fails is reported at once and never retried behind the person's back.
    expect(mutations?.retry ?? 0).toBe(0)
  })

  it('retries a failed read once, and refreshes when the connection returns', () => {
    const { queries } = createQueryClient().getDefaultOptions()
    expect(queries?.retry).toBe(1)
    // networkMode 'always' turns this off by default; it is what lets an error screen recover.
    expect(queries?.refetchOnReconnect).toBe(true)
    expect(queries?.refetchOnWindowFocus).toBe(true)
  })
})

describe('while the browser reports itself offline', () => {
  it('still loads a page', async () => {
    goOffline()
    openInventory()
    expect(await screen.findByRole('link', { name: /^Milk/ })).toBeInTheDocument()
  })

  it('still saves, at once and only once', async () => {
    const dialog = await markAsUsedOffline()
    expect(await screen.findByText(/Marked as used/)).toBeInTheDocument()
    expect(dialog).not.toHaveAttribute('open')
    expect(saves()).toHaveLength(1)

    // Nothing was held back to be sent when the connection returns.
    setNetwork(true)
    await client.resumePausedMutations()
    expect(saves()).toHaveLength(1)
  })

  it('shows the error when a read really fails, and "Try again" recovers', async () => {
    goOffline()
    db.fail = true
    openInventory()
    expect(
      await screen.findByText('We couldn’t load your inventory', {}, { timeout: 4000 }),
    ).toBeInTheDocument()
    expect(db.calls).toHaveLength(2) // the one automatic retry still happens

    db.fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: /^Milk/ })).toBeInTheDocument()
  })

  it('keeps what was loaded when a refresh fails, and says so', async () => {
    openInventory()
    await screen.findByRole('link', { name: /^Milk/ })
    goOffline()
    db.fail = true
    void client.refetchQueries()
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent(
      'We couldn’t refresh your inventory',
    )
    expect(screen.getByRole('link', { name: /^Milk/ })).toBeInTheDocument()
  })

  it('shows the error when a save really fails, and can be tried again or cancelled', async () => {
    const dialog = await markAsUsedOffline({ fail: true })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'We couldn’t save this item. Please try again.',
    )
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(saves()).toHaveLength(1) // saves are never retried automatically

    db.fail = false
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as used' }))
    expect(await screen.findByText(/Marked as used/)).toBeInTheDocument()
    expect(saves()).toHaveLength(2)
  })

  it('recovers by itself when the connection returns', async () => {
    goOffline()
    db.fail = true
    openInventory()
    await screen.findByText('We couldn’t load your inventory', {}, { timeout: 4000 })

    db.fail = false
    setNetwork(true)
    await waitFor(() => expect(screen.getByRole('link', { name: /^Milk/ })).toBeInTheDocument())
  })
})
