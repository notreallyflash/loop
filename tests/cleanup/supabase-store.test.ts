/**
 * Offline tests of the Supabase cleanup adapter: a mock client records every query (table,
 * columns, filters, mutation) and returns canned rows, so the exact filters and the mapping to
 * the CleanupStore shapes are checked without any network or database.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { CleanupRefused } from './cleanup.ts'
import { createSupabaseCleanupStore, supabaseCleanupStore } from './supabase-store.ts'

type Result = { data: unknown; error: unknown }

/** A recorded query: `profiles select(id) eq(default_household_id,h1)`. */
function mockClient(results: Record<string, Result>, auth: Record<string, Result> = {}) {
  const queries: string[] = []
  const authCalls: string[] = []

  const from = (table: string) => {
    const ops: string[] = []
    const record = () => `${table} ${ops.join(' ')}`
    const settle = () => {
      const query = record()
      queries.push(query)
      const result = results[query]
      if (!result) throw new Error(`unexpected query: ${query}`)
      return Promise.resolve(result)
    }
    const builder = {
      select(columns: string) {
        ops.push(`select(${columns})`)
        return builder
      },
      delete() {
        ops.push('delete')
        return builder
      },
      eq(column: string, value: string) {
        ops.push(`eq(${column},${value})`)
        return builder
      },
      maybeSingle() {
        ops.push('maybeSingle')
        return settle()
      },
      then(resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) {
        return settle().then(resolve, reject)
      },
    }
    return builder
  }

  const authResult = (call: string) => {
    authCalls.push(call)
    const result = auth[call]
    if (!result) throw new Error(`unexpected auth call: ${call}`)
    return Promise.resolve(result)
  }
  const client = {
    from,
    auth: {
      admin: {
        listUsers: ({ page, perPage }: { page: number; perPage: number }) =>
          authResult(`listUsers ${page}/${perPage}`),
        getUserById: (id: string) => authResult(`getUserById ${id}`),
        deleteUser: (id: string) => authResult(`deleteUser ${id}`),
      },
    },
  }
  return {
    store: supabaseCleanupStore(client as unknown as SupabaseClient),
    queries,
    authCalls,
  }
}

const ok = (data: unknown): Result => ({ data, error: null })

describe('supabaseCleanupStore: exact filters and declared shapes', () => {
  it('householdsOf: household_members by user_id, mapped to ids', async () => {
    const m = mockClient({
      'household_members select(household_id) eq(user_id,u1)': ok([
        { household_id: 'h1' },
        { household_id: 'h2' },
      ]),
    })
    expect(await m.store.householdsOf('u1')).toEqual(['h1', 'h2'])
    expect(m.queries).toEqual(['household_members select(household_id) eq(user_id,u1)'])
  })

  it('membersOf: selects user_id and role by household_id, mapped to { userId, role }', async () => {
    const m = mockClient({
      'household_members select(user_id, role) eq(household_id,h1)': ok([
        { user_id: 'u1', role: 'owner' },
        { user_id: 'u2', role: 'member' },
      ]),
    })
    expect(await m.store.membersOf('h1')).toEqual([
      { userId: 'u1', role: 'owner' },
      { userId: 'u2', role: 'member' },
    ])
    expect(m.queries).toEqual(['household_members select(user_id, role) eq(household_id,h1)'])
  })

  it('defaultHouseholdOf: profiles by id, one row or none', async () => {
    const m = mockClient({
      'profiles select(default_household_id) eq(id,u1) maybeSingle': ok({
        default_household_id: 'h1',
      }),
      'profiles select(default_household_id) eq(id,u2) maybeSingle': ok({
        default_household_id: null,
      }),
      'profiles select(default_household_id) eq(id,u3) maybeSingle': ok(null),
    })
    expect(await m.store.defaultHouseholdOf('u1')).toBe('h1')
    expect(await m.store.defaultHouseholdOf('u2')).toBeNull()
    expect(await m.store.defaultHouseholdOf('u3')).toBeNull()
  })

  it('defaultUsersOf: profiles by default_household_id, mapped to user ids', async () => {
    const m = mockClient({
      'profiles select(id) eq(default_household_id,h1)': ok([{ id: 'u1' }, { id: 'u9' }]),
    })
    expect(await m.store.defaultUsersOf('h1')).toEqual(['u1', 'u9'])
    expect(m.queries).toEqual(['profiles select(id) eq(default_household_id,h1)'])
  })

  it('deleteHousehold: deletes by id only and returns the number of rows removed', async () => {
    const m = mockClient({ 'households delete eq(id,h1) select(id)': ok([{ id: 'h1' }]) })
    expect(await m.store.deleteHousehold('h1')).toBe(1)
    expect(m.queries).toEqual(['households delete eq(id,h1) select(id)'])
  })

  it('getUser: maps to { id, email }; a 404 is "no such user"; other errors throw', async () => {
    const m = mockClient(
      {},
      {
        'getUserById u1': ok({ user: { id: 'u1', email: 'a@loop.test', phone: 'x' } }),
        'getUserById gone': { data: { user: null }, error: { status: 404, message: 'not found' } },
        'getUserById err': { data: { user: null }, error: { status: 500, message: 'boom' } },
      },
    )
    expect(await m.store.getUser('u1')).toEqual({ id: 'u1', email: 'a@loop.test' })
    expect(await m.store.getUser('gone')).toBeNull()
    await expect(m.store.getUser('err')).rejects.toMatchObject({ status: 500 })
  })

  it('listUsers: reads every page and maps to { id, email }', async () => {
    const page1 = Array.from({ length: 200 }, (_, i) => ({ id: `u${i}`, email: `${i}@x`, x: 1 }))
    const m = mockClient(
      {},
      {
        'listUsers 1/200': ok({ users: page1 }),
        'listUsers 2/200': ok({ users: [{ id: 'last', email: null }] }),
      },
    )
    const users = await m.store.listUsers()
    expect(users).toHaveLength(201)
    expect(users[0]).toEqual({ id: 'u0', email: '0@x' })
    expect(users[200]).toEqual({ id: 'last', email: null })
    expect(m.authCalls).toEqual(['listUsers 1/200', 'listUsers 2/200'])
  })

  it('deleteUser: one Auth admin call by id; an error throws', async () => {
    const m = mockClient(
      {},
      { 'deleteUser u1': ok({}), 'deleteUser u2': { data: null, error: new Error('nope') } },
    )
    await m.store.deleteUser('u1')
    await expect(m.store.deleteUser('u2')).rejects.toThrow('nope')
    expect(m.authCalls).toEqual(['deleteUser u1', 'deleteUser u2'])
  })

  it('passes query errors through instead of treating them as empty', async () => {
    const m = mockClient({
      'household_members select(household_id) eq(user_id,u1)': {
        data: null,
        error: new Error('rls'),
      },
    })
    await expect(m.store.householdsOf('u1')).rejects.toThrow('rls')
  })
})

describe('createSupabaseCleanupStore', () => {
  it('checks the target before making any client', () => {
    expect(() =>
      createSupabaseCleanupStore({
        VITE_SUPABASE_URL: 'https://abcdefgh.supabase.co',
        SUPABASE_SECRET_KEY: 'sb_secret_x',
      }),
    ).toThrow(CleanupRefused)
  })
})
