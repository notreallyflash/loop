/**
 * Deterministic rules: fingerprint canonicalisation (O1), timestamps (O3), same-transaction
 * repeats (O2) and the stable immutability error code (O7, C2).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ERROR_CODES, createRun, readSql, stateOf, uid, type Run } from './harness.ts'

let run: Run
const q = async <T = Record<string, unknown>>(text: string, values?: unknown[]) =>
  (await run.admin.query(run.sql(text), values)).rows[0] as T
const one = async (text: string, values?: unknown[]) =>
  Object.values(await q(`select ${text} as v`, values))[0]

beforeAll(async () => {
  run = await createRun()
})
afterAll(async () => {
  await run?.drop()
})

describe('error codes', () => {
  it('every LP code raised by the model is documented, and every documented code is raised', () => {
    const raised = new Set(
      [...readSql('ledger-model.sql').matchAll(/errcode = '(LP\d{3})'/g)].map((m) => m[1]),
    )
    expect([...raised].sort()).toEqual(Object.keys(ERROR_CODES).sort())
  })
})

describe('O3 — timestamps need an explicit offset', () => {
  it('normalises every offset form to one UTC epoch', async () => {
    const forms = ['2026-12-07T12:00:00+03:00', '2026-12-07T09:00:00Z', '2026-12-07 05:00:00-0400']
    for (const form of forms)
      expect(await one('__S__.canonical_ts($1)::text', [form])).toBe('1796634000')
  })
  it('keeps milliseconds and drops trailing zeros', async () => {
    expect(await one(`__S__.canonical_ts('2026-12-07T09:00:00.250Z')::text`)).toBe('1796634000.25')
  })
  it('rejects a timestamp without an offset with LP008', async () => {
    expect(
      await stateOf(run.admin, run.sql(`select __S__.canonical_ts('2026-12-07 12:00:00')`)),
    ).toBe('LP008')
  })
  it('why: without an offset the instant depends on the session time zone', async () => {
    await run.admin.query('begin')
    await run.admin.query(`set local time zone 'Asia/Kuwait'`)
    const kuwait = await one(`extract(epoch from '2026-12-07 12:00:00'::timestamptz)::text`)
    await run.admin.query(`set local time zone 'UTC'`)
    const utc = await one(`extract(epoch from '2026-12-07 12:00:00'::timestamptz)::text`)
    await run.admin.query('rollback')
    expect(kuwait).not.toBe(utc)
  })
})

describe('O1 — fingerprint canonicalisation', () => {
  const canon = (json: string, clearable = '{}') =>
    one(`__S__.canonical($1::jsonb, $2::text[])::text`, [json, clearable])

  it('treats a null optional field as absent', async () => {
    expect(await canon('{"label":"Milk","note":null}')).toBe(await canon('{"label":"Milk"}'))
  })
  it('keeps an explicit null for a clearable field (clear ≠ unchanged)', async () => {
    expect(await canon('{"expiry_date":null}', '{expiry_date}')).toBe('{"expiry_date": null}')
    expect(await canon('{}', '{expiry_date}')).toBe('{}')
  })
  it('canonicalises numbers with trim_scale', async () => {
    expect(await canon('{"q":2.000,"p":1.50}')).toBe('{"p": 1.5, "q": 2}')
    expect(await canon('{"q":100.000,"z":0.000}')).toBe('{"q": 100, "z": 0}')
  })
  it('ignores key order', async () => {
    expect(await canon('{"b":1,"a":2}')).toBe(await canon('{"a":2,"b":1}'))
  })
  it('why: numeric(12,3) renders 1.500, so text forms differ without trim_scale', async () => {
    expect(await one(`(1.5::numeric(12,3))::text`)).toBe('1.500')
    expect(await one(`trim_scale(1.5::numeric(12,3))::text`)).toBe('1.5')
  })
})

describe('O2 — the same request twice in one transaction', () => {
  it('raises LP003 and the mutation runs once', async () => {
    const db = run.admin
    await db.query('begin')
    try {
      await q(`select __S__.add_item($1, $2, 'o2 item', 5)`, [uid('2a1'), uid('2b1')])
      await q(`select __S__.consume($1, $2, 1)`, [uid('2c1'), uid('2b1')])
      await db.query('savepoint again')
      expect(
        await stateOf(db, run.sql(`select __S__.consume($1, $2, 1)`), [uid('2c1'), uid('2b1')]),
      ).toBe('LP003')
      await db.query('rollback to savepoint again')
      expect(
        await one(`(select count(*) from __S__.events where request_id = $1)::int`, [uid('2c1')]),
      ).toBe(1)
      expect(await one(`(select qty from __S__.items where id = $1)::text`, [uid('2b1')])).toBe(
        '4.000',
      )
    } finally {
      await db.query('rollback')
    }
  })
})

describe('O7 / C2 — immutable requests report LP001', () => {
  const actor = uid('7a1')
  const request = uid('7f1')
  const change = (text: string) => stateOf(run.admin, run.sql(text), [request])

  beforeAll(async () => {
    await q(`insert into __S__.actors values ($1)`, [actor])
    await q(
      `insert into __P__.mutation_requests (request_id, operation, fingerprint, actor_id) values ($1, 'consume', '{}', $2)`,
      [request, actor],
    )
  })

  it('rejects an UPDATE of another column', async () => {
    expect(
      await change(
        `update __P__.mutation_requests set fingerprint = '{"x":1}' where request_id = $1`,
      ),
    ).toBe('LP001')
  })
  it('rejects clearing actor_id while the actor still exists', async () => {
    expect(
      await change(`update __P__.mutation_requests set actor_id = null where request_id = $1`),
    ).toBe('LP001')
  })
  it('rejects DELETE and TRUNCATE', async () => {
    expect(await change(`delete from __P__.mutation_requests where request_id = $1`)).toBe('LP001')
    expect(await stateOf(run.admin, run.sql(`truncate __P__.mutation_requests cascade`))).toBe(
      'LP001',
    )
  })
  it('reports LP001, not 42501, to a non-owner that cannot read the actor table', async () => {
    const db = run.admin
    await db.query('begin')
    try {
      await db.query(
        run.sql(`grant usage on schema __S__, __P__ to authenticated;
        grant update, select on __P__.mutation_requests to authenticated; set local role authenticated`),
      )
      expect(
        await change(`update __P__.mutation_requests set actor_id = null where request_id = $1`),
      ).toBe('LP001')
    } finally {
      await db.query('rollback')
    }
  })
  it('still allows the genuine FK ON DELETE SET NULL', async () => {
    await q(`delete from __S__.actors where id = $1`, [actor])
    expect(
      await one(
        `(select coalesce(actor_id::text, 'null') from __P__.mutation_requests where request_id = $1)`,
        [request],
      ),
    ).toBe('null')
  })
  it('rejects any further change to the actor-less row', async () => {
    expect(
      await change(`update __P__.mutation_requests set operation = 'x' where request_id = $1`),
    ).toBe('LP001')
  })
})
