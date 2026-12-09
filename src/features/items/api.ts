import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import type { Urgency } from '@/lib/expiry'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/types/database'
import { isUuid, type ItemPayload } from './item-schema'
import { useLocalToday } from './useLocalToday'
import { withUrgency, withUrgencyByRank } from './urgency'

export type ItemRow = Database['public']['Tables']['items']['Row']
export type Category = Pick<
  Database['public']['Tables']['categories']['Row'],
  'id' | 'slug' | 'name' | 'icon'
>
export type Item = ItemRow & { category: Category | null }
export type ItemWithUrgency = Item & { urgency: Urgency }

export type ItemStatus = Database['public']['Enums']['item_status']

export const queryKeys = {
  household: ['household'] as const,
  /** Prefix for every item query (active list, details, future history/Insights). */
  items: ['items'] as const,
  activeItems: ['items', 'active'] as const,
  item: (id: string) => ['items', 'detail', id] as const,
  categories: ['categories'] as const,
}

const ITEM_SELECT = '*, category:categories(id, slug, name, icon)'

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

/*
 * The cache holds the raw rows; urgency is derived when they are read (`select`) for the current
 * local day from useLocalToday. A page left open past local midnight re-renders with the new
 * day's urgency from the cached rows: no refetch, and the query keys are unchanged.
 */

/** Active items, most urgent first, with urgency on the client's current local date. */
export function useActiveItems() {
  const today = useLocalToday()
  const select = useCallback((items: Item[]) => withUrgencyByRank(items, today), [today])
  return useQuery({
    queryKey: queryKeys.activeItems,
    queryFn: async (): Promise<Item[]> => {
      const { data, error } = await supabase
        .from('items')
        .select(ITEM_SELECT)
        .eq('status', 'active')
        .order('date', { ascending: true, nullsFirst: false })
      if (error) throw error
      return data
    },
    select,
  })
}

/** One item in the household, in any status (active, used or discarded). Null if not found. */
export function useItem(id: string | undefined) {
  const today = useLocalToday()
  const select = useCallback((item: Item | null) => item && withUrgency(item, today), [today])
  return useQuery({
    queryKey: queryKeys.item(id ?? ''),
    enabled: isUuid(id),
    queryFn: async (): Promise<Item | null> => {
      const { data, error } = await supabase
        .from('items')
        .select(ITEM_SELECT)
        .eq('id', id!)
        .maybeSingle()
      if (error) throw error
      return data
    },
    select,
  })
}

/** Predefined categories plus any the household adds later, in display order. */
export function useCategories() {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: async (): Promise<Category[]> => {
      const { data, error } = await supabase
        .from('categories')
        .select('id, slug, name, icon')
        .order('sort_order')
        .order('name')
      if (error) throw error
      return data
    },
    staleTime: 30 * 60_000,
  })
}

/**
 * After any item change, refetch every item query (Today, Inventory, details
 * and future Insights all read under the ['items'] prefix).
 */
function useInvalidateItems() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.items })
}

export function useCreateItem() {
  const invalidate = useInvalidateItems()
  return useMutation({
    mutationFn: async ({ householdId, payload }: { householdId: string; payload: ItemPayload }) => {
      const { data, error } = await supabase
        .from('items')
        .insert({ ...payload, household_id: householdId })
        .select('id')
        .single()
      if (error) throw error
      return data
    },
    onSuccess: invalidate,
  })
}

/** Edits an active item. Used/discarded items are history and are never edited. */
export function useUpdateItem() {
  const invalidate = useInvalidateItems()
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: ItemPayload }) => {
      const { data, error } = await supabase
        .from('items')
        .update(payload)
        .eq('id', id)
        // A form opened before the item was closed elsewhere must not change history.
        .eq('status', 'active')
        .select('id')
        .single()
      if (error) throw error
      return data
    },
    onSuccess: invalidate,
  })
}

/** Mark as used / discarded (leaves the active inventory, kept for history), or restore. */
export function useSetItemStatus() {
  const invalidate = useInvalidateItems()
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ItemStatus }) => {
      const { data, error } = await supabase
        .from('items')
        .update({ status })
        .eq('id', id)
        .select('id, status')
        .single()
      if (error) throw error
      return data
    },
    onSuccess: invalidate,
  })
}
