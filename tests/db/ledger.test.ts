/**
 * C4 / P1 — the ledger is the source of truth: snapshots come from the previous event, the
 * deferred check re-reads the item at COMMIT, events are immutable and undo is LIFO.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, createRun, label, stateOf, uid, type Run } from './harness.ts'
import { checkInvariants } from './invariants.ts'

let run: Run
const sql = (text: string, values?: unknown[]) => run.admin.query(run.sql(text), values)
const state = async (id: string) =>
  (await sql(`select qty::text || '/v' || version as s from __S__.items where id = $1`, [id]))
    .rows[0]?.s as string | undefined
/** Runs statements in one transaction; resolves to 'ok' or the SQLSTATE raised (incl. at COMMIT). */
const txState = async (statements: string[]) => {
  await run.admin.query('begin')
  for (const text of statements) {
    const s = await stateOf(run.admin, run.sql(text))
    if (s !== 'ok') {
      await run.admin.query('rollback')
      return s
    }
  }
  return stateOf(run.admin, 'commit')
}
const add = (req: string, item: string, qty: number) =>
  `select __S__.add_item('${uid(req)}', '${uid(item)}', 'x', ${qty})`
const consume = (req: string, item: string, qty: number) =>
  `select __S__.consume('${uid(req)}', '${uid(item)}', ${qty})`

beforeAll(async () => {
  run = await createRun()
})
afterAll(async () => {
  if (run) expect(await checkInvariants(run)).toEqual([])
  await run?.drop()
})

describe('C4 — deferred consistency check', () => {
  it('accepts an item and several events in one transaction', async () => {
    expect(
      await txState([add('d01', 'd1', 5), consume('d02', 'd1', 1), consume('d03', 'd1', 2)]),
    ).toBe('ok')
    expect(await state(uid('d1'))).toBe('2.000/v3')
  })
  it('accepts interleaved items in one transaction', async () => {
    expect(
      await txState([
        add('d11', 'd2', 5),
        add('d12', 'd3', 5),
        consume('d13', 'd2', 1),
        consume('d14', 'd3', 2),
      ]),
    ).toBe('ok')
    expect([await state(uid('d2')), await state(uid('d3'))]).toEqual(['4.000/v2', '3.000/v2'])
  })
  it('accepts an item with no events in the genesis state (0, v0)', async () => {
    expect(
      await txState([`insert into __S__.items (id, label) values ('${uid('d4')}', 'genesis')`]),
    ).toBe('ok')
  })
  it('accepts a temporary mismatch repaired before COMMIT', async () => {
    expect(
      await txState([
        `update __S__.items set qty = 99 where id = '${uid('d1')}'`,
        `update __S__.items set qty = 2 where id = '${uid('d1')}'`,
      ]),
    ).toBe('ok')
  })
  it('rejects a direct quantity write at COMMIT and leaves the item unchanged', async () => {
    expect(await txState([`update __S__.items set qty = 50 where id = '${uid('d1')}'`])).toBe(
      '23514',
    )
    expect(await state(uid('d1'))).toBe('2.000/v3')
  })
  it('rejects a direct version write at COMMIT', async () => {
    expect(await txState([`update __S__.items set version = 9 where id = '${uid('d1')}'`])).toBe(
      '23514',
    )
  })
  it('rejects a valid event followed by a direct overwrite; the whole transaction rolls back', async () => {
    expect(
      await txState([
        consume('d21', 'd1', 1),
        `update __S__.items set qty = 40 where id = '${uid('d1')}'`,
      ]),
    ).toBe('23514')
    expect(await state(uid('d1'))).toBe('2.000/v3')
  })
  it('rejects stock without a ledger', async () => {
    expect(
      await txState([
        `insert into __S__.items (id, label, qty) values ('${uid('d5')}', 'no ledger', 5)`,
      ]),
    ).toBe('23514')
  })
  it('SET CONSTRAINTS IMMEDIATE raises the violation inside the transaction', async () => {
    expect(
      await txState([
        `update __S__.items set qty = 7 where id = '${uid('d1')}'`,
        `set constraints all immediate`,
      ]),
    ).toBe('23514')
  })
})

describe('P1 — snapshot from the ledger, not the item row', () => {
  it('a tampered item is repaired by the next event instead of being absorbed', async () => {
    expect(
      await txState([
        `update __S__.items set qty = 500 where id = '${uid('d2')}'`,
        consume('d31', 'd2', 1),
      ]),
    ).toBe('ok')
    expect(await state(uid('d2'))).toBe('3.000/v3')
  })
})

describe('stock and immutability', () => {
  it('an event that would take stock below zero fails immediately with LP004', async () => {
    expect(await txState([consume('d41', 'd3', 4)])).toBe('LP004')
    expect(await state(uid('d3'))).toBe('3.000/v2')
  })
  it('events cannot be updated, deleted or truncated (LP001)', async () => {
    expect(await stateOf(run.admin, run.sql(`update __S__.events set delta = 0`))).toBe('LP001')
    expect(await stateOf(run.admin, run.sql(`delete from __S__.events`))).toBe('LP001')
    expect(await stateOf(run.admin, run.sql(`truncate __S__.events`))).toBe('LP001')
  })
})

describe('LIFO undo', () => {
  const eventOf = async (req: string) =>
    Number((await sql(`select id from __S__.events where request_id = $1`, [uid(req)])).rows[0].id)
  const reverse = async (req: string, event: number) =>
    label(await call(run.admin, run.sql(`__S__.reverse('${uid(req)}', ${event})`)))

  it('only the latest effective event can be reversed, and only once', async () => {
    expect(
      await txState([add('e01', 'e1', 10), consume('e02', 'e1', 2), consume('e03', 'e1', 3)]),
    ).toBe('ok')
    expect(await reverse('e11', await eventOf('e02'))).toBe('error:LP006')
    expect(await reverse('e12', await eventOf('e03'))).toBe('applied')
    expect(await reverse('e13', await eventOf('e03'))).toBe('error:LP006')
    expect(await reverse('e14', await eventOf('e12'))).toBe('error:LP006')
    expect(await reverse('e15', await eventOf('e02'))).toBe('applied')
    expect(await state(uid('e1'))).toBe('10.000/v5')
  })
})
