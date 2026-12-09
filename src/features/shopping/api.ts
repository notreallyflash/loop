import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Category } from '@/features/items/api'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'
import {
  checkedMutation,
  clearCompleted,
  listRefetchGuards,
  refetchWhenIdle,
  removeMutation,
  shoppingKeys,
} from './mutations'

export { shoppingKeys }

type ShoppingRow = Database['public']['Tables']['shopping_list_items']['Row']

export type ShoppingEntry = Pick<
  ShoppingRow,
  'id' | 'name' | 'is_checked' | 'quantity' | 'unit' | 'created_at'
> & { category: Category | null }

/*
 * Shopping list queries live under ['shopping'], apart from ['items']: item changes do not alter
 * the list itself, and the "in stock" hints read the active items query, which item changes
 * already refresh. Ordering and rollback rules for changes are in ./mutations.
 */

const ENTRY_SELECT =
  'id, name, is_checked, quantity, unit, created_at, category:categories(id, slug, name, icon)'

export const ENTRY_NAME_MAX = 120

/**
 * The household's list (RLS returns only the signed-in user's household) in saved order:
 * oldest first. Ticking an entry never moves it.
 */
export function useShoppingList() {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: shoppingKeys.list,
    queryFn: async (): Promise<ShoppingEntry[]> => {
      const { data, error } = await supabase
        .from('shopping_list_items')
        .select(ENTRY_SELECT)
        .order('created_at', { ascending: true })
        .order('name')
      if (error) throw error
      return data
    },
    ...listRefetchGuards(queryClient),
  })
}

export function useAddShoppingEntry() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationKey: shoppingKeys.add,
    mutationFn: async ({ householdId, name }: { householdId: string; name: string }) => {
      const { data, error } = await supabase
        .from('shopping_list_items')
        .insert({ household_id: householdId, name: name.trim() })
        .select('id')
        .single()
      if (error) throw error
      return data
    },
    onSettled: () => refetchWhenIdle(queryClient),
  })
}

/** Ticks one entry on or off; see checkedMutation. */
export function useSetShoppingEntryChecked(id: string) {
  const queryClient = useQueryClient()
  return useMutation(
    checkedMutation(queryClient, id, async (checked) => {
      const { error } = await supabase
        .from('shopping_list_items')
        .update({ is_checked: checked })
        .eq('id', id)
        .select('id')
        .single()
      if (error) throw error
    }),
  )
}

/** Removes one entry; see removeMutation. */
export function useRemoveShoppingEntry(id: string) {
  const queryClient = useQueryClient()
  return useMutation(
    removeMutation(queryClient, id, async () => {
      const { error } = await supabase
        .from('shopping_list_items')
        .delete()
        .eq('id', id)
        .select('id')
        .single()
      if (error) throw error
    }),
  )
}

/**
 * "Clear completed" for the ticked entries on screen; see clearCompleted. Each delete is limited
 * to one entry and to `is_checked = true`, so an entry unticked before its turn is kept.
 */
export function useClearCompleted() {
  const queryClient = useQueryClient()
  return (ids: readonly string[]) =>
    clearCompleted(queryClient, ids, async (id) => {
      const { error } = await supabase
        .from('shopping_list_items')
        .delete()
        .eq('id', id)
        .eq('is_checked', true)
      if (error) throw error
    })
}
