/**
 * Row-level security checks against the running local Supabase, using real
 * Auth sessions with the public (publishable) key — exactly what the browser
 * gets. Requires `npm run db:start` and `npm run seed:demo -- --apply`.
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
let other: SupabaseClient<Database>
let otherUserId: string
let demoHouseholdId: string
let demoItemId: string

beforeAll(async () => {
  demo = client()
  const { error } = await demo.auth.signInWithPassword({ email: demoEmail, password: demoPassword })
  if (error)
    throw new Error(
      `Demo sign-in failed — run npm run seed:demo -- --apply first (${error.message})`,
    )

  other = client()
  const email = testEmail(currentRunId(), 'rls-other')
  const { data, error: signUpErr } = await other.auth.signUp({
    email,
    password: 'another-user-123',
    options: { data: { display_name: 'Tester' } },
  })
  if (signUpErr || !data.user) throw signUpErr ?? new Error('sign-up failed')
  otherUserId = data.user.id
})

// Household first, then the user, and only this suite's own account of this run: see
// tests/cleanup/cleanup.ts. Any unexpected state (another member, a demo household, a second
// household) refuses loudly and deletes nothing; `npm run test:cleanup` can then inspect the run.
afterAll(async () => {
  if (!otherUserId) return
  await cleanupRunUsers(createSupabaseCleanupStore(process.env), {
    runId: currentRunId(),
    demoEmail,
    userIds: [otherUserId],
  })
})

describe('demo account', () => {
  it('signs in and sees its own household inventory', async () => {
    const { data: profile } = await demo.from('profiles').select('default_household_id').single()
    expect(profile?.default_household_id).toBeTruthy()
    demoHouseholdId = profile!.default_household_id!

    const { data: items, error } = await demo
      .from('items')
      .select('id, name, status, household_id')
      .eq('status', 'active')
    expect(error).toBeNull()
    expect(items!.length).toBeGreaterThanOrEqual(10)
    expect(items!.every((i) => i.household_id === demoHouseholdId)).toBe(true)
    demoItemId = items![0]!.id
  })

  it('sees predefined categories', async () => {
    const { data } = await demo.from('categories').select('slug').is('household_id', null)
    expect(data!.map((c) => c.slug)).toContain('vegetables')
  })
})

describe('isolation between users', () => {
  it('gives a new user their own empty household', async () => {
    const { data: households } = await other.from('households').select('id, name')
    expect(households).toHaveLength(1)
    expect(households![0]!.id).not.toBe(demoHouseholdId)
    expect(households![0]!.name).toBe("Tester's home")

    const { data: items } = await other.from('items').select('id')
    expect(items).toEqual([])
  })

  it('cannot read the demo household or its items', async () => {
    const { data: hh } = await other.from('households').select('id').eq('id', demoHouseholdId)
    expect(hh).toEqual([])
    const { data: item } = await other.from('items').select('id').eq('id', demoItemId)
    expect(item).toEqual([])
  })

  it('cannot insert into the demo household', async () => {
    const { error } = await other
      .from('items')
      .insert({ household_id: demoHouseholdId, name: 'Intruder', storage: 'pantry' })
    expect(error?.code).toBe('42501') // RLS violation
  })

  it('cannot update or delete demo items', async () => {
    const { data: updated } = await other
      .from('items')
      .update({ name: 'Hacked' })
      .eq('id', demoItemId)
      .select()
    expect(updated).toEqual([])
    const { data: deleted } = await other.from('items').delete().eq('id', demoItemId).select()
    expect(deleted).toEqual([])
  })

  it('cannot add itself to the demo household', async () => {
    const { error } = await other
      .from('household_members')
      .insert({ household_id: demoHouseholdId, user_id: otherUserId, role: 'member' })
    expect(error).not.toBeNull()
  })
})

describe('anonymous access', () => {
  it('reads nothing without a session', async () => {
    const anon = client()
    const { data: items } = await anon.from('items').select('id')
    expect(items ?? []).toEqual([])
    const { data: cats } = await anon.from('categories').select('id')
    expect(cats ?? []).toEqual([])
  })
})

describe('data rules', () => {
  it('rejects a date without its label type', async () => {
    const { error } = await demo.from('items').insert({
      household_id: demoHouseholdId,
      name: 'Bad row',
      storage: 'fridge',
      date: '2026-12-31',
    })
    expect(error?.code).toBe('23514') // check constraint
  })

  it('stamps status_changed_at when an item is used, and clears it on undo', async () => {
    const { data: created } = await demo
      .from('items')
      .insert({ household_id: demoHouseholdId, name: 'Temp item', storage: 'pantry' })
      .select('id')
      .single()
    const id = created!.id

    const { data: used } = await demo
      .from('items')
      .update({ status: 'used' })
      .eq('id', id)
      .select('status_changed_at')
      .single()
    expect(used!.status_changed_at).not.toBeNull()

    const { data: undone } = await demo
      .from('items')
      .update({ status: 'active' })
      .eq('id', id)
      .select('status_changed_at')
      .single()
    expect(undone!.status_changed_at).toBeNull()

    await demo.from('items').delete().eq('id', id)
  })
})

describe('item lifecycle (add, edit, use, discard) in your own household', () => {
  let householdId: string
  let categoryId: string
  let itemId: string

  beforeAll(async () => {
    const { data: hh } = await other.from('households').select('id').single()
    householdId = hh!.id
    const { data: cat } = await other.from('categories').select('id').eq('slug', 'dairy').single()
    categoryId = cat!.id
  })

  it('adds an item with a category, quantity, storage and labelled date', async () => {
    const { data, error } = await other
      .from('items')
      .insert({
        household_id: householdId,
        category_id: categoryId,
        name: 'Labneh',
        quantity: 1.5,
        unit: 'tub',
        storage: 'fridge',
        date_type: 'use_by',
        date: '2026-12-09',
      })
      .select('id, status, created_by, date_type')
      .single()
    expect(error).toBeNull()
    expect(data!.status).toBe('active')
    expect(data!.created_by).toBe(otherUserId)
    expect(data!.date_type).toBe('use_by')
    itemId = data!.id
  })

  it('edits it, including removing the date (both date fields cleared together)', async () => {
    const { data, error } = await other
      .from('items')
      .update({ name: 'Labneh balls', quantity: 2, date_type: null, date: null })
      .eq('id', itemId)
      .select('name, quantity, date, date_type')
      .single()
    expect(error).toBeNull()
    expect(data).toEqual({ name: 'Labneh balls', quantity: 2, date: null, date_type: null })
  })

  it('marks it discarded: it leaves the active list but stays in history', async () => {
    const { error } = await other.from('items').update({ status: 'discarded' }).eq('id', itemId)
    expect(error).toBeNull()

    const { data: active } = await other.from('items').select('id').eq('status', 'active')
    expect(active!.map((i) => i.id)).not.toContain(itemId)

    const { data: history } = await other
      .from('items')
      .select('status, status_changed_at')
      .eq('id', itemId)
      .single()
    expect(history!.status).toBe('discarded')
    expect(history!.status_changed_at).not.toBeNull()
  })

  it('restores it to the active inventory', async () => {
    const { data } = await other
      .from('items')
      .update({ status: 'active' })
      .eq('id', itemId)
      .select('status, status_changed_at')
      .single()
    expect(data).toEqual({ status: 'active', status_changed_at: null })
  })

  it.each([
    ['a zero quantity', { quantity: 0 }],
    ['a blank name', { name: '   ' }],
    ['a date type without a date', { date_type: 'best_before' as const, date: null }],
    ['a date without a date type', { date_type: null, date: '2026-12-31' }],
  ])('rejects %s at the database', async (_label, patch) => {
    const { error } = await other.from('items').update(patch).eq('id', itemId)
    expect(error?.code).toBe('23514') // check constraint
  })

  it('cannot move its item into another household', async () => {
    const { error } = await other
      .from('items')
      .update({ household_id: demoHouseholdId })
      .eq('id', itemId)
    expect(error?.code).toBe('42501')
  })

  it('cannot mark another household’s item as used', async () => {
    const { data } = await other
      .from('items')
      .update({ status: 'used' })
      .eq('id', demoItemId)
      .select()
    expect(data).toEqual([])
    const { data: still } = await demo.from('items').select('status').eq('id', demoItemId).single()
    expect(still!.status).toBe('active')
  })
})
