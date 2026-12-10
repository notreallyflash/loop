import { QueryClient } from '@tanstack/react-query'

/**
 * The app's query client: the defaults every read and save uses.
 *
 * `networkMode: 'always'`: requests are sent even when the browser says it is offline. It can be
 * wrong (a local backend needs no network), and by default TanStack Query would hold each request
 * until the network returned: pages load forever, and a save looks stuck, then happens later by
 * surprise. Sent anyway, a request either works or fails with the usual error and retry.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: true,
        networkMode: 'always',
        // 'always' would turn this off; it is what lets a failed page recover by itself.
        refetchOnReconnect: true,
      },
      mutations: { networkMode: 'always' },
    },
  })
}
