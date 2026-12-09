import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useClearCompleted } from './api'

// Records every query the hooks build instead of sending it. No network or database.
const calls = vi.hoisted(() => [] as string[][])
vi.mock('@/lib/supabase', () => {
  const builder = (log: string[]): unknown =>
    new Proxy(
      {},
      {
        get: (_target, method: string) => {
          // Awaiting the builder runs the query: report success with no rows.
          if (method === 'then')
            return (resolve: (value: unknown) => void) => {
              calls.push(log)
              resolve({ data: [], error: null })
            }
          return (...args: unknown[]) =>
            builder([...log, `${method}(${args.map((a) => JSON.stringify(a)).join(', ')})`])
        },
      },
    )
  return { supabase: builder([]) }
})

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient()
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

describe('useClearCompleted (L3)', () => {
  it('deletes each captured entry by id, and only while it is still ticked', async () => {
    calls.length = 0
    const { result } = renderHook(() => useClearCompleted(), { wrapper })
    let outcome: Awaited<ReturnType<ReturnType<typeof useClearCompleted>>> | undefined
    await act(async () => {
      outcome = await result.current(['id-1', 'id-2'])
    })

    expect(calls).toEqual([
      ['from("shopping_list_items")', 'delete()', 'eq("id", "id-1")', 'eq("is_checked", true)'],
      ['from("shopping_list_items")', 'delete()', 'eq("id", "id-2")', 'eq("is_checked", true)'],
    ])
    // Never a household-wide delete that could catch entries ticked since.
    expect(calls.flat().some((c) => c.includes('household_id'))).toBe(false)
    expect(outcome).toEqual({ removed: ['id-1', 'id-2'], failed: [] })
  })
})
