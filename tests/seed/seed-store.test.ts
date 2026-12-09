/**
 * Offline tests of the seed's Supabase adapter (scripts/seed-store.ts): a mock client records
 * every query (table, columns, filters, mutation) and answers from a responder, so the exact
 * filters, paging, chunking, returned shapes and error handling are checked without any
 * network, database or credentials.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { SeedDeleteFailed, type ItemRow, type ShoppingRow } from '../../scripts/seed-core.ts'
import { supabaseSeedStore } from '../../scripts/seed-store.ts'

type Result = { data: unknown; error: unknown }
type Responder = (query: string) => Result

const ITEM_COLUMNS =
  'id, household_id, created_by, category_id, name, quantity, unit, storage, date_type, date, purchase_price, status, added_at, status_changed_at'
const SHOPPING_COLUMNS = 'id, household_id, created_by, category_id, name, is_checked'

/**
 * A recorded query: `items delete eq(household_id,h1) in(id,[a,b]) select(id)`. The responder
 * answers each settled query; an exception it throws becomes a rejected request.
 */
function mockClient(respond: Responder, auth: Record<string, Result | Result[]> = {}) {
  const queries: string[] = []
  const payloads: unknown[] = []
  const authCalls: { call: string; args: unknown[] }[] = []

  const from = (table: string) => {
    const ops: string[] = []
    const settle = () => {
      const query = `${table} ${ops.join(' ')}`
      queries.push(query)
      try {
        return Promise.resolve(respond(query))
      } catch (err) {
        return Promise.reject(err)
      }
    }
    const builder = {
      select(columns: string) {
        ops.push(`select(${columns})`)
        return builder
      },
      insert(rows: unknown[]) {
        ops.push(`insert(${rows.length})`)
        payloads.push(rows)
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
      is(column: string, value: null) {
        ops.push(`is(${column},${value})`)
        return builder
      },
      in(column: string, values: string[]) {
        ops.push(`in(${column},[${values.join(',')}])`)
        return builder
      },
      order(column: string) {
        ops.push(`order(${column})`)
        return builder
      },
      range(from: number, to: number) {
        ops.push(`range(${from},${to})`)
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

  const authResult = (call: string, ...args: unknown[]) => {
    authCalls.push({ call, args })
    const queued = auth[call]
    const result = Array.isArray(queued) ? queued.shift() : queued
    if (!result) throw new Error(`unexpected auth call: ${call}`)
    return Promise.resolve(result)
  }
  const client = {
    from,
    auth: {
      admin: {
        listUsers: ({ page, perPage }: { page: number; perPage: number }) =>
          authResult(`listUsers ${page}/${perPage}`),
        createUser: (attrs: unknown) => authResult('createUser', attrs),
        updateUserById: (id: string, attrs: unknown) => authResult(`updateUserById ${id}`, attrs),
      },
    },
  }
  return {
    store: supabaseSeedStore(client as unknown as SupabaseClient),
    queries,
    payloads,
    authCalls,
  }
}

const ok = (data: unknown): Result => ({ data, error: null })
/** A responder from a table of exact queries; anything else is a test failure. */
const exactly =
  (results: Record<string, Result>): Responder =>
  (query) => {
    const result = results[query]
    if (!result) throw new Error(`unexpected query: ${query}`)
    return result
  }
const ids = (n: number, prefix = 'r') => Array.from({ length: n }, (_, i) => `${prefix}${i}`)
const deleteQuery = (table: string, h: string, chunk: string[]) =>
  `${table} delete eq(household_id,${h}) in(id,[${chunk.join(',')}]) select(id)`
/** Answers a delete with one returned row per id in the query (all found). */
const deletedAll: Responder = (query) => {
  const list = /in\(id,\[(.*)\]\)/.exec(query)?.[1] ?? ''
  return ok(list ? list.split(',').map((id) => ({ id })) : [])
}

describe('supabaseSeedStore: account and household reads', () => {
  it('defaultHouseholdOf: profiles by id, one row or none', async () => {
    const m = mockClient(
      exactly({
        'profiles select(default_household_id) eq(id,u1) maybeSingle': ok({
          default_household_id: 'h1',
        }),
        'profiles select(default_household_id) eq(id,u2) maybeSingle': ok({
          default_household_id: null,
        }),
        'profiles select(default_household_id) eq(id,u3) maybeSingle': ok(null),
      }),
    )
    expect(await m.store.defaultHouseholdOf('u1')).toBe('h1')
    expect(await m.store.defaultHouseholdOf('u2')).toBeNull()
    expect(await m.store.defaultHouseholdOf('u3')).toBeNull()
  })

  it('household: households by id, mapped to { id, name }; none is null', async () => {
    const m = mockClient(
      exactly({
        'households select(id, name) eq(id,h1) maybeSingle': ok({ id: 'h1', name: 'Home', x: 1 }),
        'households select(id, name) eq(id,h2) maybeSingle': ok(null),
      }),
    )
    expect(await m.store.household('h1')).toEqual({ id: 'h1', name: 'Home' })
    expect(await m.store.household('h2')).toBeNull()
    expect(m.queries).toEqual([
      'households select(id, name) eq(id,h1) maybeSingle',
      'households select(id, name) eq(id,h2) maybeSingle',
    ])
  })

  it('membersOf: household_members by household_id, mapped to { userId, role }', async () => {
    const m = mockClient(
      exactly({
        'household_members select(user_id, role) eq(household_id,h1)': ok([
          { user_id: 'u1', role: 'owner' },
          { user_id: 'u2', role: 'member' },
        ]),
      }),
    )
    expect(await m.store.membersOf('h1')).toEqual([
      { userId: 'u1', role: 'owner' },
      { userId: 'u2', role: 'member' },
    ])
  })

  it('predefinedCategories: only categories with household_id IS NULL, mapped to { id, slug }', async () => {
    const m = mockClient(
      exactly({
        'categories select(id, slug) is(household_id,null)': ok([
          { id: 'c1', slug: 'dairy', name: 'Dairy' },
          { id: 'c2', slug: 'fruit' },
        ]),
      }),
    )
    expect(await m.store.predefinedCategories()).toEqual([
      { id: 'c1', slug: 'dairy' },
      { id: 'c2', slug: 'fruit' },
    ])
    expect(m.queries).toEqual(['categories select(id, slug) is(household_id,null)'])
  })

  it.each([
    ['defaultHouseholdOf', (s: ReturnType<typeof supabaseSeedStore>) => s.defaultHouseholdOf('u1')],
    ['household', (s: ReturnType<typeof supabaseSeedStore>) => s.household('h1')],
    ['membersOf', (s: ReturnType<typeof supabaseSeedStore>) => s.membersOf('h1')],
    ['predefinedCategories', (s: ReturnType<typeof supabaseSeedStore>) => s.predefinedCategories()],
  ])('%s passes a query error through instead of treating it as empty', async (_name, call) => {
    const m = mockClient(() => ({ data: null, error: { message: 'permission denied' } }))
    await expect(call(m.store)).rejects.toMatchObject({ message: 'permission denied' })
  })
})

describe('supabaseSeedStore: household rows, every page, scoped to the household', () => {
  it('items: id and status of one household, ordered by id, first page 0–999', async () => {
    const m = mockClient(
      exactly({
        'items select(id, status) eq(household_id,h1) order(id) range(0,999)': ok([
          { id: 'i1', status: 'active' },
          { id: 'i2', status: 'used' },
        ]),
      }),
    )
    expect(await m.store.items('h1')).toEqual([
      { id: 'i1', status: 'active' },
      { id: 'i2', status: 'used' },
    ])
    expect(m.queries).toHaveLength(1)
  })

  it('shopping: id, name, is_checked and category_id of one household', async () => {
    const entry = { id: 's1', name: 'Milk', is_checked: true, category_id: null }
    const m = mockClient(
      exactly({
        'shopping_list_items select(id, name, is_checked, category_id) eq(household_id,h1) order(id) range(0,999)':
          ok([entry]),
      }),
    )
    expect(await m.store.shopping('h1')).toEqual([entry])
  })

  it('reads across pages until a short page: 1000 + 1000 + 3 rows in three requests', async () => {
    const all = ids(2003, 'i').map((id) => ({ id, status: 'active' }))
    const m = mockClient((query) => {
      const [, from, to] = /range\((\d+),(\d+)\)/.exec(query)!.map(Number)
      return ok(all.slice(from, to! + 1))
    })
    const rows = await m.store.items('h1')
    expect(rows).toHaveLength(2003)
    expect(rows.map((r) => r.id)).toEqual(all.map((r) => r.id))
    expect(m.queries).toEqual([
      'items select(id, status) eq(household_id,h1) order(id) range(0,999)',
      'items select(id, status) eq(household_id,h1) order(id) range(1000,1999)',
      'items select(id, status) eq(household_id,h1) order(id) range(2000,2999)',
    ])
  })

  it('asks for one more page when a page is exactly full, and stops at the empty one', async () => {
    const m = mockClient((query) =>
      ok(query.includes('range(0,999)') ? ids(1000, 's').map((id) => ({ id })) : []),
    )
    expect(await m.store.shopping('h1')).toHaveLength(1000)
    expect(m.queries).toHaveLength(2)
    expect(m.queries[1]).toContain('range(1000,1999)')
  })

  it('throws when a later page fails, rather than returning the rows read so far', async () => {
    const m = mockClient((query) =>
      query.includes('range(0,999)')
        ? ok(ids(1000).map((id) => ({ id, status: 'active' })))
        : { data: null, error: { message: 'timeout' } },
    )
    await expect(m.store.items('h1')).rejects.toMatchObject({ message: 'timeout' })
    expect(m.queries).toHaveLength(2)
  })
})

const itemRow = (name: string): ItemRow => ({
  household_id: 'h1',
  created_by: 'u1',
  category_id: 'c1',
  name,
  quantity: 1.5,
  unit: 'bag',
  storage: 'fridge',
  date_type: 'best_before',
  date: '2026-12-10',
  purchase_price: 0.45,
  status: 'active',
  added_at: '2026-12-06T14:00:00.000Z',
  status_changed_at: null,
})
const shoppingRow = (name: string): ShoppingRow => ({
  household_id: 'h1',
  created_by: 'u1',
  category_id: 'c1',
  name,
  is_checked: false,
})

describe('supabaseSeedStore: inserts return the stored rows', () => {
  it('insertItems: sends the rows unchanged and selects every compared column', async () => {
    const rows = [itemRow('Spinach'), itemRow('Milk')]
    // Postgres numerics may come back as strings; the adapter returns them as stored and the
    // seed compares with Number() (tested in seed.test.ts).
    const stored = rows.map((r, i) => ({
      ...r,
      id: `i${i}`,
      quantity: '1.50',
      purchase_price: '0.450',
    }))
    const m = mockClient(exactly({ [`items insert(2) select(${ITEM_COLUMNS})`]: ok(stored) }))
    expect(await m.store.insertItems(rows)).toEqual(stored)
    expect(m.payloads).toEqual([rows])
    expect(m.queries).toEqual([`items insert(2) select(${ITEM_COLUMNS})`])
  })

  it('insertShopping: sends the rows unchanged and selects every compared column', async () => {
    const rows = [shoppingRow('Lettuce')]
    const stored = [{ ...rows[0], id: 's1' }]
    const m = mockClient(
      exactly({ [`shopping_list_items insert(1) select(${SHOPPING_COLUMNS})`]: ok(stored) }),
    )
    expect(await m.store.insertShopping(rows)).toEqual(stored)
    expect(m.payloads).toEqual([rows])
  })

  it.each([
    ['insertItems', (s: ReturnType<typeof supabaseSeedStore>) => s.insertItems([itemRow('A')])],
    [
      'insertShopping',
      (s: ReturnType<typeof supabaseSeedStore>) => s.insertShopping([shoppingRow('A')]),
    ],
  ])('%s passes an insert error through', async (_name, call) => {
    const m = mockClient(() => ({ data: null, error: { message: 'violates check constraint' } }))
    await expect(call(m.store)).rejects.toMatchObject({ message: 'violates check constraint' })
    expect(m.queries).toHaveLength(1)
  })
})

describe('supabaseSeedStore: deletes in chunks of 100, every chunk scoped to the household', () => {
  it('250 item ids: three requests of 100, 100 and 50 ids, returning 250', async () => {
    const list = ids(250, 'i')
    const m = mockClient(deletedAll)
    expect(await m.store.deleteItems('h1', list)).toBe(250)
    expect(m.queries).toEqual([
      deleteQuery('items', 'h1', list.slice(0, 100)),
      deleteQuery('items', 'h1', list.slice(100, 200)),
      deleteQuery('items', 'h1', list.slice(200)),
    ])
  })

  it('shopping: exactly 100 ids is one request; 101 is two (100 + 1)', async () => {
    const m = mockClient(deletedAll)
    expect(await m.store.deleteShopping('h1', ids(100, 's'))).toBe(100)
    expect(m.queries).toEqual([deleteQuery('shopping_list_items', 'h1', ids(100, 's'))])
    m.queries.length = 0
    const list = ids(101, 's')
    expect(await m.store.deleteShopping('h1', list)).toBe(101)
    expect(m.queries).toEqual([
      deleteQuery('shopping_list_items', 'h1', list.slice(0, 100)),
      deleteQuery('shopping_list_items', 'h1', ['s100']),
    ])
  })

  it('returns the number of rows actually deleted, not the number asked for', async () => {
    // Rows of another household (or already gone) are not returned by the scoped delete.
    const m = mockClient((query) =>
      query.includes('[i0,') ? ok([{ id: 'i0' }]) : deletedAll(query),
    )
    expect(await m.store.deleteItems('h1', ids(150, 'i'))).toBe(51)
  })

  it('makes no request for an empty id list', async () => {
    const m = mockClient(deletedAll)
    expect(await m.store.deleteItems('h1', [])).toBe(0)
    expect(m.queries).toEqual([])
  })

  it('stops at a failing third chunk with SeedDeleteFailed: 200 of 250 deleted', async () => {
    const list = ids(250, 'i')
    const m = mockClient((query) =>
      query.includes('[i200,')
        ? { data: null, error: { message: 'connection reset' } }
        : deletedAll(query),
    )
    const err = await m.store.deleteItems('h1', list).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(SeedDeleteFailed)
    expect(err).toMatchObject({ table: 'items', deleted: 200, requested: 250 })
    expect((err as SeedDeleteFailed).cause).toEqual({ message: 'connection reset' })
    expect((err as Error).message).toBe(
      'deleting from items failed after 200 of 250 rows were deleted: connection reset',
    )
    expect(m.queries).toHaveLength(3)
  })

  it('stops at a request that throws (network) with the count so far, and sends no more', async () => {
    const list = ids(350, 's')
    const m = mockClient((query) => {
      if (query.includes('[s100,')) throw new TypeError('fetch failed')
      return deletedAll(query)
    })
    const err = await m.store.deleteShopping('h1', list).catch((e: unknown) => e)
    expect(err).toMatchObject({ table: 'shopping_list_items', deleted: 100, requested: 350 })
    expect(m.queries).toHaveLength(2)
  })

  it('reports 0 deleted when the first chunk fails', async () => {
    const m = mockClient(() => ({ data: null, error: { message: 'nope' } }))
    await expect(m.store.deleteItems('h1', ids(5))).rejects.toMatchObject({
      deleted: 0,
      requested: 5,
    })
  })

  it('treats a response with neither rows nor error as a failure, not as 0 deleted', async () => {
    const m = mockClient(() => ({ data: null, error: null }))
    await expect(m.store.deleteShopping('h1', ids(3))).rejects.toThrow(
      'deleting from shopping_list_items failed after 0 of 3 rows were deleted: no rows returned',
    )
  })

  it('never puts a key-like token from the cause into its message', async () => {
    const m = mockClient(() => ({
      data: null,
      error: { message: 'bad apikey sb_secret_abcdef123 rejected' },
    }))
    const err = (await m.store.deleteItems('h1', ids(1)).catch((e: unknown) => e)) as Error
    expect(err.message).not.toContain('sb_secret_abcdef123')
    expect(err.message).toContain('[redacted]')
  })
})

describe('supabaseSeedStore: Auth admin calls', () => {
  it('listUsers: reads every page of 200 and maps to { id, email }', async () => {
    const page1 = ids(200, 'u').map((id) => ({ id, email: `${id}@x`, phone: '1' }))
    const m = mockClient(exactly({}), {
      'listUsers 1/200': ok({ users: page1 }),
      'listUsers 2/200': ok({ users: [{ id: 'last', email: undefined }] }),
    })
    const users = await m.store.listUsers()
    expect(users).toHaveLength(201)
    expect(users[0]).toEqual({ id: 'u0', email: 'u0@x' })
    expect(users[200]).toEqual({ id: 'last', email: undefined })
    expect(m.authCalls.map((c) => c.call)).toEqual(['listUsers 1/200', 'listUsers 2/200'])
  })

  it('listUsers: an error on a later page throws', async () => {
    const m = mockClient(exactly({}), {
      'listUsers 1/200': ok({ users: ids(200, 'u').map((id) => ({ id, email: null })) }),
      'listUsers 2/200': { data: { users: [] }, error: { message: 'rate limited' } },
    })
    await expect(m.store.listUsers()).rejects.toMatchObject({ message: 'rate limited' })
  })

  it('createUser: confirmed email, display name in metadata; returns the new id', async () => {
    const m = mockClient(exactly({}), {
      createUser: [
        ok({ user: { id: 'u-new' } }),
        { data: { user: null }, error: new Error('exists') },
      ],
    })
    expect(await m.store.createUser('demo@loop.test', 'pw-12345678', 'Noor')).toBe('u-new')
    expect(m.authCalls[0]!.args).toEqual([
      {
        email: 'demo@loop.test',
        password: 'pw-12345678',
        email_confirm: true,
        user_metadata: { display_name: 'Noor' },
      },
    ])
    await expect(m.store.createUser('demo@loop.test', 'pw-12345678', 'Noor')).rejects.toThrow(
      'exists',
    )
  })

  it('setPassword: updateUserById with the password and confirmed email; an error throws', async () => {
    const m = mockClient(exactly({}), {
      'updateUserById u1': ok({ user: { id: 'u1' } }),
      'updateUserById u2': { data: { user: null }, error: new Error('not found') },
    })
    await m.store.setPassword('u1', 'pw-12345678')
    expect(m.authCalls[0]!.args).toEqual([{ password: 'pw-12345678', email_confirm: true }])
    await expect(m.store.setPassword('u2', 'x')).rejects.toThrow('not found')
    expect(m.authCalls.map((c) => c.call)).toEqual(['updateUserById u1', 'updateUserById u2'])
  })

  it('makes no table query for Auth calls', async () => {
    const m = mockClient(exactly({}), { 'listUsers 1/200': ok({ users: [] }) })
    await m.store.listUsers()
    expect(m.queries).toEqual([])
  })
})
