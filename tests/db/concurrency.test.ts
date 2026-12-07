/**
 * O5 — concurrency, with genuinely separate database sessions (one pg.Client = one backend).
 *
 * Pairs: session A runs its call and keeps its transaction open; session B starts the same
 * kind of call and the test waits until PostgreSQL reports B as blocked by A
 * (pg_blocking_pids). Only then does A commit or roll back. No sleeps decide the order.
 *
 * Stress: N sessions queue behind an advisory-lock gate; once all are blocked the gate opens
 * and they race. Outcomes are compared as counts, which do not depend on who wins.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  call,
  closeAll,
  connect,
  createRun,
  label,
  uid,
  waitUntilBlocked,
  type Outcome,
  type Run,
  type Session,
} from './harness.ts'
import { checkInvariants } from './invariants.ts'

let run: Run
let deadlocksBefore = 0
const seen: string[] = []

const deadlocks = async () => {
  await run.admin.query('select pg_stat_clear_snapshot()')
  const { rows } = await run.admin.query<{ n: string }>(
    'select deadlocks::text as n from pg_stat_database where datname = current_database()',
  )
  return Number(rows[0]!.n)
}
const sql = (text: string, values?: unknown[]) => run.admin.query(run.sql(text), values)
const state = async (item: string) =>
  (
    await sql(`select qty::text || '/v' || version as s from __S__.items where id = $1`, [
      uid(item),
    ])
  ).rows[0].s
const eventsFor = async (req: string) =>
  Number(
    (await sql(`select count(*) from __S__.events where request_id = $1`, [uid(req)])).rows[0]
      .count,
  )
const eventOf = async (req: string) =>
  Number((await sql(`select id from __S__.events where request_id = $1`, [uid(req)])).rows[0].id)
const versionOf = async (item: string) =>
  Number((await sql(`select version from __S__.items where id = $1`, [uid(item)])).rows[0].version)
const reversalsOf = async (req: string) =>
  Number(
    (
      await sql(
        `select count(*) from __S__.events e join __S__.events t on t.id = e.reverses_event_id where t.request_id = $1`,
        [uid(req)],
      )
    ).rows[0].count,
  )
const consume = (req: string, item: string, qty: number, version?: number) =>
  run.sql(
    `__S__.consume('${uid(req)}', '${uid(item)}', ${qty}${version === undefined ? '' : `, ${version}`})`,
  )
const reverse = (req: string, event: number) => run.sql(`__S__.reverse('${uid(req)}', ${event})`)

/** Ends a session's transaction according to its outcome and records it. */
async function finish(session: Session, outcome: Outcome, end: 'commit' | 'rollback' = 'commit') {
  await session.query(outcome.kind === 'error' ? 'rollback' : end)
  seen.push(label(outcome))
}

/** A holds its transaction open; B is started and observed blocked by A before A ends. */
async function pair(
  name: string,
  callA: string,
  callB: string,
  endA: 'commit' | 'rollback' = 'commit',
) {
  const a = await connect(`${name}_A`)
  const b = await connect(`${name}_B`)
  try {
    await a.query('begin')
    const outA = await call(a, callA)
    await b.query('begin')
    const pendingB = call(b, callB)
    await waitUntilBlocked(run.admin, [b], a)
    await finish(a, outA, endA)
    const outB = await pendingB
    await finish(b, outB)
    return { a: outA, b: outB }
  } finally {
    await closeAll([a, b])
  }
}

let gateKey = 0
/** N sessions wait behind a gate, then race. Returns outcome counts such as {applied: 1, replay: 5}. */
async function stress(name: string, n: number, callFor: (i: number) => string) {
  const key = 7_000_000 + ++gateKey
  const gate = await connect(`${name}_gate`)
  const workers = await Promise.all(
    Array.from({ length: n }, (_, i) => connect(`${name}_W${i + 1}`)),
  )
  try {
    await gate.query('select pg_advisory_lock($1)', [key])
    const runs = workers.map(async (w, i) => {
      await w.query('select pg_advisory_lock_shared($1), pg_advisory_unlock_shared($1)', [key])
      await w.query('begin')
      const outcome = await call(w, callFor(i + 1))
      await finish(w, outcome)
      return label(outcome)
    })
    await waitUntilBlocked(run.admin, workers, gate)
    await gate.query('select pg_advisory_unlock($1)', [key])
    const labels = await Promise.all(runs)
    return labels.reduce<Record<string, number>>(
      (acc, l) => ({ ...acc, [l]: (acc[l] ?? 0) + 1 }),
      {},
    )
  } finally {
    await closeAll([gate, ...workers])
  }
}

beforeAll(async () => {
  run = await createRun()
  const fixtures: [string, number][] = [
    ['a1', 10],
    ['a2', 10],
    ['a3', 5],
    ['a4', 5],
    ['a5', 10],
    ['a6', 10],
    ['a7', 10],
    ['a8', 5],
    ['a9', 10],
    ['b1', 5],
    ['b2', 10],
  ]
  for (const [item, qty] of fixtures)
    await sql(`select __S__.add_item($1, $2, 'scenario', $3)`, [uid(`f${item}`), uid(item), qty])
  // A reversible latest event on a4 and a9.
  await sql(`select ${consume('4e1', 'a4', 2)}`)
  await sql(`select ${consume('9e1', 'a9', 2)}`)
  deadlocksBefore = await deadlocks()
})
afterAll(async () => {
  await run?.drop()
})

describe('O5 — two sessions', () => {
  it('S1 same key, same payload: one applies, the other replays the same event', async () => {
    const { a, b } = await pair('S1', consume('c1', 'a1', 1), consume('c1', 'a1', 1))
    expect([label(a), label(b)]).toEqual(['applied', 'replay'])
    expect(b.event).toBe(a.event)
    expect([await eventsFor('c1'), await state('a1')]).toEqual([1, '9.000/v2'])
  })
  it('S2 same key, different payload: the second is rejected with LP002', async () => {
    const { a, b } = await pair('S2', consume('c2', 'a2', 1), consume('c2', 'a2', 2))
    expect([label(a), label(b)]).toEqual(['applied', 'error:LP002'])
    expect([await eventsFor('c2'), await state('a2')]).toEqual([1, '9.000/v2'])
  })
  it('S3 two consumes that both fit: both apply, serialised', async () => {
    const { a, b } = await pair('S3', consume('c3a', 'a3', 2), consume('c3b', 'a3', 2))
    expect([label(a), label(b)]).toEqual(['applied', 'applied'])
    expect(await state('a3')).toBe('1.000/v3')
  })
  it('S4 second consume exceeds stock: LP004, never negative', async () => {
    const { a, b } = await pair('S4', consume('c4a', 'a8', 3), consume('c4b', 'a8', 3))
    expect([label(a), label(b)]).toEqual(['applied', 'error:LP004'])
    expect(await state('a8')).toBe('2.000/v2')
  })
  it('S5 two reversals of one event: exactly one applies, the other gets LP006', async () => {
    const event = await eventOf('4e1')
    const { a, b } = await pair('S5', reverse('c5a', event), reverse('c5b', event))
    expect([label(a), label(b)]).toEqual(['applied', 'error:LP006'])
    expect([await reversalsOf('4e1'), await state('a4')]).toEqual([1, '5.000/v3'])
  })
  it('S6 same expected version: the second gets LP005', async () => {
    const v = await versionOf('a5')
    const { a, b } = await pair('S6', consume('c6a', 'a5', 1, v), consume('c6b', 'a5', 1, v))
    expect([label(a), label(b)]).toEqual(['applied', 'error:LP005'])
    expect(await state('a5')).toBe('9.000/v2')
  })
  it('S7 holder rolls back: the waiting retry applies fresh, a later call replays', async () => {
    const { a, b } = await pair('S7', consume('c7', 'a6', 1), consume('c7', 'a6', 1), 'rollback')
    expect([label(a), label(b)]).toEqual(['applied', 'applied'])
    const later = await connect('S7_C')
    try {
      const c = await call(later, consume('c7', 'a6', 1))
      expect(label(c)).toBe('replay')
      expect(c.event).toBe(b.event)
    } finally {
      await later.end()
    }
    expect([await eventsFor('c7'), await state('a6')]).toEqual([1, '9.000/v2'])
  })
})

describe('O5 — many sessions released together', () => {
  it('S8 6 sessions, same key and payload: 1 applied, 5 replay', async () => {
    expect(await stress('S8', 6, () => consume('c8', 'a7', 1))).toEqual({ applied: 1, replay: 5 })
    expect(await eventsFor('c8')).toBe(1)
  })
  it('S9 8 sessions consume 1 of 5: 5 applied, 3 LP004, stock exactly 0', async () => {
    expect(await stress('S9', 8, (i) => consume(`9${i}0`, 'b1', 1))).toEqual({
      applied: 5,
      'error:LP004': 3,
    })
    expect(await state('b1')).toBe('0.000/v6')
  })
  it('S10 4 sessions reverse one event: 1 applied, 3 LP006', async () => {
    const event = await eventOf('9e1')
    expect(await stress('S10', 4, (i) => reverse(`a${i}0`, event))).toEqual({
      applied: 1,
      'error:LP006': 3,
    })
    expect(await reversalsOf('9e1')).toBe(1)
  })
  it('S11 5 sessions with the same expected version: 1 applied, 4 LP005', async () => {
    const v = await versionOf('b2')
    expect(await stress('S11', 5, (i) => consume(`b${i}0`, 'b2', 1, v))).toEqual({
      applied: 1,
      'error:LP005': 4,
    })
    expect(await state('b2')).toBe('9.000/v2')
  })
  it('S12 6 sessions, same key, different payloads: 1 applied, 5 LP002', async () => {
    expect(await stress('S12', 6, (i) => consume('c12', 'a7', i))).toEqual({
      applied: 1,
      'error:LP002': 5,
    })
    expect(await eventsFor('c12')).toBe(1)
  })
})

describe('O5 — afterwards', () => {
  it('every outcome is in the documented set (no deadlock, timeout or other error)', () => {
    expect(seen.filter((l) => !/^(applied|replay|error:LP00[2456])$/.test(l))).toEqual([])
  })
  it('ledger invariants hold for every item', async () => {
    expect(await checkInvariants(run)).toEqual([])
  })
  it('the database deadlock counter did not move', async () => {
    expect((await deadlocks()) - deadlocksBefore).toBe(0)
  })
})
