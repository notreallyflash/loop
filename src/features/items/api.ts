import { useQuery } from '@tanstack/react-query'
import { getUrgency, URGENCY_RANK, type Urgency } from '@/lib/expiry'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'

export type ItemRow = Database['public']['Tables']['items']['Row']
export type Category = Pick<
  Database['public']['Tables']['categories']['Row'],
  'id' | 'slug' | 'name' | 'icon'
>
export type Item = ItemRow & { category: Category | null }
export type ItemWithUrgency = Item & { urgency: Urgency }

export const queryKeys = {
  household: ['household'] as const,
  activeItems: ['items', 'active'] as const,
  categories: ['categories'] as const,
}

/** The signed-in user's current household (single-household MVP). */
export function useHousehold() {
  return useQuery({
    queryKey: queryKeys.household,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select(
          'display_name, household:households!profiles_default_household_id_fkey(id, name, currency)',
        )
        .single()
      if (error) throw error
      if (!data.household) throw new Error('No household found for this account')
      return { displayName: data.display_name, ...data.household }
    },
    staleTime: 5 * 60_000,
  })
}

/** Active items, most urgent first, with urgency computed on the client's local date. */
export function useActiveItems() {
  return useQuery({
    queryKey: queryKeys.activeItems,
    queryFn: async (): Promise<ItemWithUrgency[]> => {
      const { data, error } = await supabase
        .from('items')
        .select('*, category:categories(id, slug, name, icon)')
        .eq('status', 'active')
        .order('date', { ascending: true, nullsFirst: false })
      if (error) throw error
      const today = new Date()
      return data
        .map((item) => ({ ...item, urgency: getUrgency(item.date, today) }))
        .sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency])
    },
  })
}
