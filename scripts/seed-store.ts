/**
 * The SeedStore over the local Supabase API with the service-role key (rules: ./seed-core.ts).
 * Every table query filters on an exact id or household id; deletes are scoped to the given
 * ids AND the household. Tested offline with a mock client: tests/seed/seed-store.test.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { SeedDeleteFailed, type ItemRow, type SeedStore, type ShoppingRow } from './seed-core.ts'

const PAGE = 1000
const ID_CHUNK = 100
const ITEM_COLUMNS =
  'id, household_id, created_by, category_id, name, quantity, unit, storage, date_type, date, purchase_price, status, added_at, status_changed_at'
const SHOPPING_COLUMNS = 'id, household_id, created_by, category_id, name, is_checked'

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

export function supabaseSeedStore(admin: SupabaseClient): SeedStore {
  /** Every row of a household's table, all pages. */
  async function rowsOf<T>(table: string, columns: string, householdId: string): Promise<T[]> {
    const rows: T[] = []
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await admin
        .from(table)
        .select(columns)
        .eq('household_id', householdId)
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw error
      rows.push(...(data as T[]))
      if (data.length < PAGE) return rows
    }
  }

  /**
   * Deletes in chunks of ID_CHUNK ids, each scoped to the household, and returns how many rows
   * were deleted. Stops at the first failed chunk and throws SeedDeleteFailed carrying the
   * count deleted by the earlier chunks, so the seed can report what is left.
   */
  async function deleteIds(table: string, householdId: string, ids: string[]) {
    const deleteChunk = (chunk: string[]) =>
      admin.from(table).delete().eq('household_id', householdId).in('id', chunk).select('id')
    let deleted = 0
    for (const chunk of chunks(ids, ID_CHUNK)) {
      let response: Awaited<ReturnType<typeof deleteChunk>>
      try {
        response = await deleteChunk(chunk)
      } catch (err) {
        throw new SeedDeleteFailed(table, deleted, ids.length, err)
      }
      const { data, error } = response
      if (error) throw new SeedDeleteFailed(table, deleted, ids.length, error)
      if (!data)
        throw new SeedDeleteFailed(table, deleted, ids.length, new Error('no rows returned'))
      deleted += data.length
    }
    return deleted
  }

  return {
    async listUsers() {
      const users = []
      for (let page = 1; ; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
        if (error) throw error
        users.push(...data.users.map((u) => ({ id: u.id, email: u.email })))
        if (data.users.length < 200) return users
      }
    },
    async createUser(email, password, displayName) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      })
      if (error) throw error
      return data.user.id
    },
    async setPassword(userId, password) {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password,
        email_confirm: true,
      })
      if (error) throw error
    },
    async defaultHouseholdOf(userId) {
      const { data, error } = await admin
        .from('profiles')
        .select('default_household_id')
        .eq('id', userId)
        .maybeSingle()
      if (error) throw error
      return (data?.default_household_id as string | null | undefined) ?? null
    },
    async household(householdId) {
      const { data, error } = await admin
        .from('households')
        .select('id, name')
        .eq('id', householdId)
        .maybeSingle()
      if (error) throw error
      return data ? { id: data.id as string, name: data.name as string } : null
    },
    async membersOf(householdId) {
      const { data, error } = await admin
        .from('household_members')
        .select('user_id, role')
        .eq('household_id', householdId)
      if (error) throw error
      return data.map((r) => ({ userId: r.user_id as string, role: r.role as string }))
    },
    async predefinedCategories() {
      const { data, error } = await admin
        .from('categories')
        .select('id, slug')
        .is('household_id', null)
      if (error) throw error
      return data.map((r) => ({ id: r.id as string, slug: r.slug as string }))
    },
    items: (householdId) => rowsOf('items', 'id, status', householdId),
    shopping: (householdId) =>
      rowsOf('shopping_list_items', 'id, name, is_checked, category_id', householdId),
    async insertItems(rows) {
      const { data, error } = await admin.from('items').insert(rows).select(ITEM_COLUMNS)
      if (error) throw error
      return data as unknown as (ItemRow & { id: string })[]
    },
    async insertShopping(rows) {
      const { data, error } = await admin
        .from('shopping_list_items')
        .insert(rows)
        .select(SHOPPING_COLUMNS)
      if (error) throw error
      return data as unknown as (ShoppingRow & { id: string })[]
    },
    deleteItems: (householdId, ids) => deleteIds('items', householdId, ids),
    deleteShopping: (householdId, ids) => deleteIds('shopping_list_items', householdId, ids),
  }
}
