import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { historyKey, useItemHistory } from './api'

// Records every query the hook builds instead of sending it. No network or database.
const calls = vi.hoisted(() => [] as string[][])
vi.mock('@/lib/supabase', () => {
  const builder = (log: string[]): unknown =>
    new Proxy(
      {},
      {
        get: (_target, method: string) => {
          if (method === 'then')
            return (resolve: (value: unknown) => void) => {
              calls.push(log)
              resolve({
                data: [
                  {
                    id: 'a',
                    name: 'Milk',
                    status: 'discarded',
                    status_changed_at: null,
                    purchase_price: '0.400',
                  },
                ],
                error: null,
              })
            }
          return (...args: unknown[]) =>
            builder([...log, `${method}(${args.map((a) => JSON.stringify(a)).join(', ')})`])
        },
      },
    )
  return { supabase: builder([]) }
})

describe('useItemHistory', () => {
  it('lives under the items prefix so item mutations refresh it', () => {
    expect(historyKey.slice(0, 1)).toEqual(['items'])
  })

  it('reads only used and discarded items and normalises prices to numbers', async () => {
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(() => useItemHistory(), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(calls[0]).toContain('in("status", ["used","discarded"])')
    expect(calls[0]).toContain('range(0, 999)')
    expect(result.current.data?.[0]?.purchase_price).toBe(0.4)

    // An item mutation's invalidation of ['items'] marks history stale too.
    await client.invalidateQueries({ queryKey: ['items'] })
    await waitFor(() => expect(calls.length).toBe(2))
  })
})
