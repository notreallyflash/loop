import { useQuery } from '@tanstack/react-query'
import { queryKeys, type ItemRow } from '@/features/items/api'
import { supabase } from '@/lib/supabase'

export type HistoryItem = Pick<
  ItemRow,
  'id' | 'name' | 'status' | 'status_changed_at' | 'purchase_price'
>

/**
 * Under the ['items'] prefix, so every item mutation (which invalidates ['items']) also
 * refreshes Insights: marking an item used, discarded or restoring it is reflected at once.
 */
export const historyKey = [...queryKeys.items, 'history'] as const

/** PostgREST returns at most this many rows per request; history is read page by page. */
const PAGE_SIZE = 1000

/**
 * The household's history (RLS scopes it to the signed-in user's household): items currently
 * marked as used or discarded, most recently closed first. Restored items are active again and
 * so are not history.
 */
export function useItemHistory() {
  return useQuery({
    queryKey: historyKey,
    queryFn: async (): Promise<HistoryItem[]> => {
      const rows: HistoryItem[] = []
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from('items')
          .select('id, name, status, status_changed_at, purchase_price')
          .in('status', ['used', 'discarded'])
          .order('status_changed_at', { ascending: false, nullsFirst: false })
          .order('id')
          .range(from, from + PAGE_SIZE - 1)
        if (error) throw error
        rows.push(
          ...data.map((row) => ({
            ...row,
            // numeric(10,3): normalise in case it arrives as a string.
            purchase_price: row.purchase_price === null ? null : Number(row.purchase_price),
          })),
        )
        if (data.length < PAGE_SIZE) return rows
      }
    },
  })
}
