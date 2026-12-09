/**
 * Shopping list row-level security against the running local Supabase, with real Auth sessions
 * and the publishable key, exactly what the browser gets. Two households: the seeded demo
 * household (read only here, never written) and a fresh user's own household.
 * Requires `npm run db:start` and `npm run seed:demo -- --apply`.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { demoCredentials } from '../../scripts/demo-data.ts'
import type { Database } from '../../src/types/database.ts'
import { cleanupRunUsers } from '../cleanup/cleanup.ts'
import { createSupabaseCleanupStore } from '../cleanup/supabase-store.ts'
import { currentRunId, testEmail } from '../support/test-run.ts'

const url = process.env.VITE_SUPABASE_URL!
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!
const { email: demoEmail, password: demoPassword } = demoCredentials(process.env)

const client = () =>
  createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

let demo: SupabaseClient<Database>
let user: SupabaseClient<Database>
let userId: string
let demoHouseholdId: string
let userHouseholdId: string
/** A seeded entry in the demo household, and its state before these tests. */
let demoEntry: Database['public']['Tables']['shopping_list_items']['Row']

beforeAll(async () => {
  demo = client()
  const { error } = await demo.auth.signInWithPassword({ email: demoEmail, password: demoPassword })
  if (error)
    throw new Error(
      `Demo sign-in failed — run npm run seed:demo -- --apply first (${error.message})`,
    )
  const { data: profile } = await demo.from('profiles').select('default_household_id').single()
  demoHouseholdId = profile!.default_household_id!
  const { data: entries } = await demo.from('shopping_list_items').select('*').order('name')
  if (!entries?.length)
    throw new Error('The demo household has no shopping list — run npm run seed:demo -- --apply')
  demoEntry = entries[0]!

  user = client()
  const { data, error: signUpErr } = await user.auth.signUp({
    email: testEmail(currentRunId(), 'rls-shopping'),
    password: 'shopping-user-123',
    options: { data: { display_name: 'Shopper' } },
  })
  if (signUpErr || !data.user) throw signUpErr ?? new Error('sign-up failed')
  userId = data.user.id
  const { data: hh } = await user.from('households').select('id').single()
  userHouseholdId = hh!.id
})

// Household first (its shopping list and items go with it), then the user, and only this
// suite's own account of this run: see tests/cleanup/cleanup.ts. Any unexpected state refuses
// loudly and deletes nothing; `npm run test:cleanup` can then inspect the run.
afterAll(async () => {
  if (!userId) return
  await cleanupRunUsers(createSupabaseCleanupStore(process.env), {
    runId: currentRunId(),
    demoEmail,
    userIds: [userId],
  })
})

/** The demo entry must be exactly as it was: nothing another household does may change it. */
async function expectDemoEntryUnchanged() {
  const { data } = await demo
    .from('shopping_list_items')
    .select('*')
    .eq('id', demoEntry.id)
    .single()
  expect(data).toEqual(demoEntry)
}

describe('shopping list: your own household', () => {
  let entryId: string

  it('starts empty for a new household', async () => {
    const { data, error } = await user.from('shopping_list_items').select('id')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('adds an entry, attributed to the signed-in user', async () => {
    const { data: dairy } = await user.from('categories').select('id').eq('slug', 'dairy').single()
    const { data, error } = await user
      .from('shopping_list_items')
      .insert({
        household_id: userHouseholdId,
        name: 'Milk',
        category_id: dairy!.id,
        quantity: 2,
        unit: 'L',
      })
      .select('id, household_id, name, is_checked, created_by')
      .single()
    expect(error).toBeNull()
    expect(data).toMatchObject({
      household_id: userHouseholdId,
      name: 'Milk',
      is_checked: false,
      created_by: userId,
    })
    entryId = data!.id
  })

  it('reads its own entries', async () => {
    const { data } = await user.from('shopping_list_items').select('id, name')
    expect(data).toEqual([{ id: entryId, name: 'Milk' }])
  })

  it('checks an entry off and renames it', async () => {
    const { data, error } = await user
      .from('shopping_list_items')
      .update({ is_checked: true, name: 'Milk (full fat)' })
      .eq('id', entryId)
      .select('is_checked, name')
      .single()
    expect(error).toBeNull()
    expect(data).toEqual({ is_checked: true, name: 'Milk (full fat)' })
  })

  it.each([
    ['a blank name', { name: '   ' }],
    ['a zero quantity', { quantity: 0 }],
    ['an over-long unit', { unit: 'x'.repeat(21) }],
  ])('rejects %s at the database', async (_label, patch) => {
    const { error } = await user.from('shopping_list_items').update(patch).eq('id', entryId)
    expect(error?.code).toBe('23514') // check constraint
  })

  it('cannot move its entry into another household', async () => {
    const { error } = await user
      .from('shopping_list_items')
      .update({ household_id: demoHouseholdId })
      .eq('id', entryId)
    expect(error?.code).toBe('42501') // WITH CHECK: the new household is not the user's
    const { data } = await user.from('shopping_list_items').select('household_id').eq('id', entryId)
    expect(data).toEqual([{ household_id: userHouseholdId }])
  })

  it('deletes its own entry', async () => {
    const { data, error } = await user
      .from('shopping_list_items')
      .delete()
      .eq('id', entryId)
      .select('id')
    expect(error).toBeNull()
    expect(data).toEqual([{ id: entryId }])
    const { data: after } = await user.from('shopping_list_items').select('id')
    expect(after).toEqual([])
  })
})

describe('shopping list: another household', () => {
  // No client-side filter in these queries: whatever comes back is what RLS allows.
  it('sees only its own household when it asks for everything', async () => {
    const { data: theirs } = await user.from('shopping_list_items').select('household_id')
    expect(theirs!.every((r) => r.household_id === userHouseholdId)).toBe(true)

    const { data: demos } = await demo.from('shopping_list_items').select('household_id')
    expect(demos!.length).toBeGreaterThan(0)
    expect(demos!.every((r) => r.household_id === demoHouseholdId)).toBe(true)
  })

  it('cannot read another household’s entries, even by id or household', async () => {
    const { data: byId } = await user
      .from('shopping_list_items')
      .select('id')
      .eq('id', demoEntry.id)
    expect(byId).toEqual([])
    const { data: byHousehold } = await user
      .from('shopping_list_items')
      .select('id')
      .eq('household_id', demoHouseholdId)
    expect(byHousehold).toEqual([])
  })

  it('cannot add to another household’s list', async () => {
    const { error } = await user
      .from('shopping_list_items')
      .insert({ household_id: demoHouseholdId, name: 'Intruder' })
    expect(error?.code).toBe('42501')
    const { data } = await demo.from('shopping_list_items').select('id').eq('name', 'Intruder')
    expect(data).toEqual([])
  })

  it('cannot update another household’s entry', async () => {
    const { data, error } = await user
      .from('shopping_list_items')
      .update({ is_checked: !demoEntry.is_checked, name: 'Hacked' })
      .eq('id', demoEntry.id)
      .select()
    expect(error).toBeNull()
    expect(data).toEqual([]) // the row is invisible, so nothing matched
    await expectDemoEntryUnchanged()
  })

  it('cannot delete another household’s entry', async () => {
    const { data, error } = await user
      .from('shopping_list_items')
      .delete()
      .eq('id', demoEntry.id)
      .select()
    expect(error).toBeNull()
    expect(data).toEqual([])
    await expectDemoEntryUnchanged()
  })

  it('cannot clear another household’s list with a broad delete', async () => {
    const { data } = await user
      .from('shopping_list_items')
      .delete()
      .eq('household_id', demoHouseholdId)
      .select()
    expect(data).toEqual([])
    const { count } = await demo
      .from('shopping_list_items')
      .select('id', { count: 'exact', head: true })
    expect(count).toBeGreaterThan(0)
    await expectDemoEntryUnchanged()
  })
})

describe('shopping list: without a session', () => {
  const anon = client()

  it('reads nothing', async () => {
    const { data, error } = await anon.from('shopping_list_items').select('id')
    expect(data ?? []).toEqual([])
    expect(error?.code).toBe('42501') // anon has no privileges on the table at all
  })

  it('cannot add, change or delete entries', async () => {
    const insert = await anon
      .from('shopping_list_items')
      .insert({ household_id: demoHouseholdId, name: 'Anonymous' })
    expect(insert.error?.code).toBe('42501')

    const update = await anon
      .from('shopping_list_items')
      .update({ name: 'Anonymous' })
      .eq('id', demoEntry.id)
    expect(update.error?.code).toBe('42501')

    const remove = await anon.from('shopping_list_items').delete().eq('id', demoEntry.id)
    expect(remove.error?.code).toBe('42501')

    await expectDemoEntryUnchanged()
  })
})
