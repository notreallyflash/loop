/**
 * Row-level security checks against the running local Supabase, using real
 * Auth sessions with the public (publishable) key — exactly what the browser
 * gets. Requires `npm run db:start` and `npm run seed:demo`.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Database } from '../../src/types/database.ts'

const url = process.env.VITE_SUPABASE_URL!
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!
const secret = process.env.SUPABASE_SECRET_KEY!
const demoEmail = process.env.DEMO_EMAIL ?? 'demo@loop.test'
const demoPassword = process.env.DEMO_PASSWORD!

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
  if (error) throw new Error(`Demo sign-in failed — run npm run seed:demo first (${error.message})`)

  other = client()
  const email = `rls-${Date.now()}@loop.test`
  const { data, error: signUpErr } = await other.auth.signUp({
    email,
    password: 'another-user-123',
    options: { data: { display_name: 'Tester' } },
  })
  if (signUpErr || !data.user) throw signUpErr ?? new Error('sign-up failed')
  otherUserId = data.user.id
})

afterAll(async () => {
  if (!otherUserId) return
  const admin = createClient(url, secret, { auth: { persistSession: false } })
  await admin.auth.admin.deleteUser(otherUserId)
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
