/**
 * C1 — a request is bound to its top-level transaction through a stored xid8, so the binding
 * holds inside savepoints and PL/pgSQL EXCEPTION blocks, and retries after rollbacks are fresh.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { call, createRun, label, stateOf, uid, type Run } from './harness.ts'

let run: Run
let n = 0
const item = uid('c0')

beforeAll(async () => {
  run = await createRun()
  await run.admin.query(run.sql(`select __S__.add_item($1, $2, 'binding item', 100)`), [
    uid('c00'),
    item,
  ])
})
afterAll(async () => {
  await run?.drop()
})

/** A fresh request id per check, so checks never depend on each other. */
const nextRequest = () => uid(`c1${(++n).toString().padStart(3, '0')}`)
const consume = (request: string, qty = 1) =>
  call(run.admin, run.sql(`__S__.consume('${request}', '${item}', ${qty})`))
const tx = async (body: () => Promise<void>, end: 'commit' | 'rollback' = 'commit') => {
  await run.admin.query('begin')
  try {
    await body()
  } finally {
    await run.admin.query(end)
  }
}

describe('C1 — transaction binding', () => {
  it('why: inside a savepoint xmin is the subtransaction id, the stored xid8 is not', async () => {
    await tx(async () => {
      await run.admin.query('savepoint s')
      await run.admin.query(run.sql(`insert into __S__.actors values ($1)`), [uid('c9')])
      const { rows } = await run.admin.query(
        run.sql(
          `select (xmin = pg_current_xact_id()::xid) as by_xmin from __S__.actors where id = $1`,
        ),
        [uid('c9')],
      )
      expect(rows[0].by_xmin).toBe(false)
    }, 'rollback')
  })

  it('binds in a normal transaction', async () => {
    await tx(async () => expect(label(await consume(nextRequest()))).toBe('applied'))
  })

  it('binds inside a savepoint', async () => {
    await tx(async () => {
      await run.admin.query('savepoint s')
      expect(label(await consume(nextRequest()))).toBe('applied')
      await run.admin.query('release savepoint s')
    })
  })

  it('binds inside a PL/pgSQL EXCEPTION block', async () => {
    const request = nextRequest()
    await tx(async () => {
      const state = await stateOf(
        run.admin,
        run.sql(`do $$ begin
          begin perform __S__.consume('${request}', '${item}', 1);
          exception when others then raise; end; end $$`),
      )
      expect(state).toBe('ok')
    })
    expect(label(await consume(request))).toBe('replay')
  })

  it('a later transaction replays the same payload and rejects another (LP002)', async () => {
    const request = nextRequest()
    await tx(async () => void (await consume(request)))
    expect(label(await consume(request))).toBe('replay')
    expect(label(await consume(request, 2))).toBe('error:LP002')
  })

  it('an event cannot bind to a request from an earlier transaction (LP007)', async () => {
    const request = nextRequest()
    await tx(async () => void (await consume(request)))
    const state = await stateOf(
      run.admin,
      run.sql(
        `insert into __S__.events (item_id, request_id, kind, delta) values ($1, $2, 'consumed', -1)`,
      ),
      [item, request],
    )
    expect(state).toBe('LP007')
  })

  it('a retry after ROLLBACK TO SAVEPOINT is fresh, and replays in the next transaction', async () => {
    const request = nextRequest()
    await tx(async () => {
      await run.admin.query('savepoint s')
      expect(label(await consume(request))).toBe('applied')
      await run.admin.query('rollback to savepoint s')
      expect(label(await consume(request))).toBe('applied')
    })
    expect(label(await consume(request))).toBe('replay')
  })

  it('a retry after a failed EXCEPTION block is fresh', async () => {
    const request = nextRequest()
    await tx(async () => {
      await run.admin.query(
        run.sql(`do $$ begin
          begin perform __S__.consume('${request}', '${item}', 100000);
          exception when others then null; end; end $$`),
      )
      expect(label(await consume(request))).toBe('applied')
    })
  })

  it('a retry after a full ROLLBACK is fresh', async () => {
    const request = nextRequest()
    await tx(async () => void (await consume(request)), 'rollback')
    expect(label(await consume(request))).toBe('applied')
  })
})
