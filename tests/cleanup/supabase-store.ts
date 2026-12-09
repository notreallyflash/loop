/**
 * The CleanupStore over the local Supabase API with the service-role key. Shared by
 * scripts/test-cleanup.ts and the RLS suites' afterAll. Each method is one exact-match filter
 * (`eq` on an id): no pattern, range or "all rows" query. Rules live in ./cleanup.ts.
 *
 * Takes the env, not a URL: checkCleanupTarget runs first, so no client is ever made for
 * anything but the local LOOP API on the loopback.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { checkCleanupTarget, type CleanupStore } from './cleanup.ts'

const PAGE = 200

export function createSupabaseCleanupStore(env: Record<string, string | undefined>): CleanupStore {
  const { url, secretKey } = checkCleanupTarget(env)
  const admin = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  return supabaseCleanupStore(admin)
}

/**
 * The adapter itself, over an already-checked service-role client. Exported for the offline
 * mapping tests (supabase-store.test.ts), which pass a mock and never connect.
 */
export function supabaseCleanupStore(admin: SupabaseClient): CleanupStore {
  return {
    async listUsers() {
      const users = []
      for (let page = 1; ; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE })
        if (error) throw error
        users.push(...data.users.map((u) => ({ id: u.id, email: u.email })))
        if (data.users.length < PAGE) return users
      }
    },
    async getUser(userId) {
      const { data, error } = await admin.auth.admin.getUserById(userId)
      if (error) {
        if (error.status === 404) return null
        throw error
      }
      return data.user ? { id: data.user.id, email: data.user.email } : null
    },
    async householdsOf(userId) {
      const { data, error } = await admin
        .from('household_members')
        .select('household_id')
        .eq('user_id', userId)
      if (error) throw error
      return data.map((r) => r.household_id as string)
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
    async membersOf(householdId) {
      const { data, error } = await admin
        .from('household_members')
        .select('user_id, role')
        .eq('household_id', householdId)
      if (error) throw error
      return data.map((r) => ({ userId: r.user_id as string, role: r.role as string }))
    },
    async defaultUsersOf(householdId) {
      const { data, error } = await admin
        .from('profiles')
        .select('id')
        .eq('default_household_id', householdId)
      if (error) throw error
      return data.map((r) => r.id as string)
    },
    async deleteHousehold(householdId) {
      const { data, error } = await admin
        .from('households')
        .delete()
        .eq('id', householdId)
        .select('id')
      if (error) throw error
      return data.length
    },
    async deleteUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId)
      if (error) throw error
    },
  }
}
