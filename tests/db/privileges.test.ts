/**
 * C3 / C2 — private request table privileges, exercised with real database roles and JWT
 * claims (auth.uid()). This is the SQL-level matrix only; PostgREST exposure and real Auth API
 * deletions belong to the future authenticated integration tests.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createRun, stateOf, uid, type Run } from './harness.ts'

let run: Run
const me = uid('b01')
const other = uid('b02')
const myHousehold = uid('b0a')
const otherHousehold = uid('b0b')

beforeAll(async () => {
  run = await createRun('privileges.sql')
  await run.admin.query(run.sql(`insert into __S__.actors values ($1), ($2)`), [me, other])
  await run.admin.query(run.sql(`insert into __S__.members values ($1, $2), ($3, $4)`), [
    myHousehold,
    me,
    otherHousehold,
    other,
  ])
  // Rows owned by someone else and an actor-less row, written by the owner.
  await run.admin.query(
    run.sql(`insert into __P__.mutation_requests (request_id, household_id, operation, fingerprint, actor_id)
      values ($1, $2, 'consume', '{}', $3), ($4, $2, 'consume', '{}', null)`),
    [uid('b91'), otherHousehold, other, uid('b92')],
  )
})
afterAll(async () => {
  await run?.drop()
})

/** Runs `text` as a role (optionally with a JWT subject) in a transaction that is rolled back. */
async function as(
  role: 'authenticated' | 'anon' | 'service_role',
  sub: string | null,
  text: string,
  setup = '',
) {
  const db = run.admin
  await db.query('begin')
  try {
    if (setup) await db.query(run.sql(setup))
    if (sub)
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub, role: role }),
      ])
    await db.query(`set local role ${role}`)
    return await stateOf(db, run.sql(text))
  } finally {
    await db.query('rollback')
  }
}
const insert = (cols: string, values: string) =>
  `insert into __P__.mutation_requests (${cols}) values (${values})`

describe('C3 — authenticated INSERT', () => {
  it('own request: actor_id comes from auth.uid() and txid is bound', async () => {
    const db = run.admin
    await db.query('begin')
    try {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: me, role: 'authenticated' }),
      ])
      await db.query('set local role authenticated')
      const { rows } = await db.query(
        run.sql(`${insert('request_id, household_id, operation, fingerprint', `'${uid('b11')}', '${myHousehold}', 'consume', '{}'`)}
          returning actor_id, txid = pg_current_xact_id() as bound`),
      )
      expect(rows[0]).toEqual({ actor_id: me, bound: true })
    } finally {
      await db.query('rollback')
    }
  })

  const cases: [string, string, string][] = [
    [
      'forged actor_id',
      'request_id, household_id, operation, fingerprint, actor_id',
      `'${uid('b12')}', '${myHousehold}', 'c', '{}', '${other}'`,
    ],
    [
      'actor_id even as self',
      'request_id, household_id, operation, fingerprint, actor_id',
      `'${uid('b13')}', '${myHousehold}', 'c', '{}', '${me}'`,
    ],
    [
      'forged txid',
      'request_id, household_id, operation, fingerprint, txid',
      `'${uid('b14')}', '${myHousehold}', 'c', '{}', '1'`,
    ],
    [
      'forged created_at',
      'request_id, household_id, operation, fingerprint, created_at',
      `'${uid('b15')}', '${myHousehold}', 'c', '{}', now()`,
    ],
    [
      'household the user is not in',
      'request_id, household_id, operation, fingerprint',
      `'${uid('b16')}', '${otherHousehold}', 'c', '{}'`,
    ],
  ]
  it.each(cases)('rejects %s with 42501', async (_name, cols, values) => {
    expect(await as('authenticated', me, insert(cols, values))).toBe('42501')
  })
  it('rejects an insert without a JWT', async () => {
    expect(
      await as(
        'authenticated',
        null,
        insert(
          'request_id, household_id, operation, fingerprint',
          `'${uid('b17')}', '${myHousehold}', 'c', '{}'`,
        ),
      ),
    ).toBe('42501')
  })
})

describe('C3 — visibility and other privileges', () => {
  it('a user sees only their own requests (not others, not actor-less rows)', async () => {
    const db = run.admin
    await db.query('begin')
    try {
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: me, role: 'authenticated' }),
      ])
      await db.query('set local role authenticated')
      await db.query(
        run.sql(
          insert(
            'request_id, household_id, operation, fingerprint',
            `'${uid('b18')}', '${myHousehold}', 'c', '{}'`,
          ),
        ),
      )
      const { rows } = await db.query(run.sql(`select request_id from __P__.mutation_requests`))
      expect(rows.map((r) => r.request_id)).toEqual([uid('b18')])
    } finally {
      await db.query('rollback')
    }
  })
  it.each([
    ['UPDATE', `update __P__.mutation_requests set operation = 'x'`],
    ['DELETE', `delete from __P__.mutation_requests`],
    ['TRUNCATE', `truncate __P__.mutation_requests`],
    ['UPDATE clearing actor_id', `update __P__.mutation_requests set actor_id = null`],
  ])('authenticated %s is refused (42501)', async (_name, text) => {
    expect(await as('authenticated', me, text)).toBe('42501')
  })
  it('anon and service_role cannot read the private table', async () => {
    expect(await as('anon', null, `select * from __P__.mutation_requests`)).toBe('42501')
    expect(await as('service_role', null, `select * from __P__.mutation_requests`)).toBe('42501')
  })
})

describe('C2 — actor guard under non-owner roles', () => {
  it('a mistaken UPDATE grant still cannot clear actor_id (LP001)', async () => {
    const text = `update __P__.mutation_requests set actor_id = null where request_id = '${uid('b91')}'`
    const grant = `grant update on __P__.mutation_requests to authenticated;
      create policy temp_update on __P__.mutation_requests for update to authenticated using (true);`
    expect(await as('authenticated', other, text, grant)).toBe('LP001')
  })
  it('a deleter without SELECT on the actor table still passes the guard via FK SET NULL', async () => {
    const db = run.admin
    await db.query('begin')
    try {
      await db.query(run.sql(`grant delete on __S__.actors to authenticated`))
      await db.query('set local role authenticated')
      expect(await stateOf(db, run.sql(`delete from __S__.actors`))).toBe('ok')
      await db.query('reset role')
      const { rows } = await db.query(
        run.sql(
          `select count(*)::int as n from __P__.mutation_requests where actor_id is not null`,
        ),
      )
      expect(rows[0].n).toBe(0)
    } finally {
      await db.query('rollback')
    }
  })
})
