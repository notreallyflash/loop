/**
 * Test-only helpers for item pages: fixture rows, a recording stand-in for `@/lib/supabase`
 * (no network or database) and a QueryClient + router wrapper. Imported only by *.test.tsx.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { DateType } from '@/lib/expiry'
import type { Item } from './api'

/** A local wall-clock time (no "Z"), so tests hold in any time zone. */
export const localTime = (y: number, m: number, d: number, h = 0, min = 0, s = 0) =>
  new Date(y, m - 1, d, h, min, s)

let seq = 0
export function itemRow(
  name: string,
  date_type: DateType | null,
  date: string | null,
  extra: Partial<Item> = {},
): Item {
  seq += 1
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    household_id: 'household-1',
    category_id: null,
    category: null,
    name,
    quantity: 1,
    unit: 'piece',
    storage: 'fridge',
    date_type,
    date,
    purchase_price: null,
    notes: null,
    status: 'active',
    status_changed_at: null,
    added_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    created_by: null,
    ...extra,
  }
}

/** Rows the mocked client returns (or `fail`s to), and every query chain it was asked to run. */
export const db = { rows: [] as Item[], calls: [] as string[][], fail: false }

/** A stand-in for `supabase` that records each awaited query chain and answers from `db.rows`. */
export function supabaseMock() {
  const builder = (log: string[]): unknown =>
    new Proxy(
      {},
      {
        get: (_target, method: string) => {
          if (method === 'then')
            return (resolve: (value: unknown) => void) => {
              db.calls.push(log)
              if (db.fail) return resolve({ data: null, error: { message: 'boom' } })
              const idFilter = log.find((c) => c.startsWith('eq("id"'))
              if (log.some((c) => c.startsWith('maybeSingle'))) {
                const id = idFilter && JSON.parse(`[${idFilter.slice(3, -1)}]`)[1]
                resolve({ data: db.rows.find((r) => r.id === id) ?? null, error: null })
              } else {
                resolve({ data: db.rows, error: null })
              }
            }
          return (...args: unknown[]) =>
            builder([...log, `${method}(${args.map((a) => JSON.stringify(a)).join(', ')})`])
        },
      },
    )
  return { supabase: builder([]) }
}

/** Renders `element` at `path` (matched by `route`) with a fresh QueryClient. */
export function renderAt(element: ReactNode, path: string, route = '*') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...view, client }
}
