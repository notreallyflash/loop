/**
 * Shared helpers for the database tests: guarded connections, a private schema pair per test
 * file (always dropped afterwards), outcome capture and lock-wait synchronisation.
 *
 * Concurrency is real: every session is its own pg.Client (own backend process). Ordering is
 * made deterministic by waiting until PostgreSQL reports a session as blocked, not by sleeping.
 */
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { checkContainer, checkDatabase, connectionConfig, targetUrl } from './target.ts'

export const SCHEMA_MARK = 'loop-dbtest'
export const RUN_SCHEMA = /^loop_dbtest_[0-9a-f]{12}_[sp]$/

/** Stable error codes from the architecture record (O7). */
export const ERROR_CODES = {
  LP001: 'immutable record change rejected',
  LP002: 'idempotency key reused with a different payload',
  LP003: 'request repeated in the same transaction',
  LP004: 'insufficient stock',
  LP005: 'stale expected version',
  LP006: 'event not reversible',
  LP007: 'event not bound to a request of this transaction',
  LP008: 'timestamp without explicit offset',
} as const

/** Deterministic UUIDs: uid('a1') → 00000000-0000-4000-8000-0000000000a1. */
export const uid = (tag: string) => `00000000-0000-4000-8000-${tag.padStart(12, '0')}`

export type Session = pg.Client & { pid: number; label: string }

/** Container and content checks, run once per test worker before any connection is used. */
let verified: Promise<void> | undefined

/** Opens a guarded session. Every test connection goes through here. */
export async function connect(label: string): Promise<Session> {
  const client = new pg.Client({
    ...connectionConfig(targetUrl()), // validated parts only, never the raw URL string
    application_name: `loop_dbtest_${label}`.slice(0, 63),
    // A stuck test fails instead of hanging; no test legitimately waits this long.
    statement_timeout: 30_000,
    lock_timeout: 20_000,
  }) as Session
  await client.connect()
  try {
    verified ??= (async () => {
      checkContainer()
      await checkDatabase(client)
    })()
    await verified
  } catch (error) {
    await client.end()
    throw error
  }
  const { rows } = await client.query<{ pid: number }>('select pg_backend_pid() as pid')
  client.pid = rows[0]!.pid
  client.label = label
  return client
}

export type Run = {
  s: string
  p: string
  /** Replaces __S__ / __P__ with this run's schema names. */
  sql: (text: string) => string
  admin: Session
  drop: () => Promise<void>
}

const SQL_DIR = new URL('./sql/', import.meta.url)
export const readSql = (name: string) => readFileSync(new URL(name, SQL_DIR), 'utf8')

/** Creates this file's schema pair and loads the verification model into it. */
export async function createRun(...files: string[]): Promise<Run> {
  const admin = await connect('admin')
  const id = randomBytes(6).toString('hex')
  const s = `loop_dbtest_${id}_s`
  const p = `loop_dbtest_${id}_p`
  const sql = (text: string) => text.replaceAll('__S__', s).replaceAll('__P__', p)
  let dropped = false
  const drop = async () => {
    if (dropped) return
    dropped = true
    try {
      await dropRunSchemas(admin, [p, s])
    } finally {
      await admin.end()
    }
  }
  try {
    await admin.query(`create schema ${s}; create schema ${p};`)
    const mark = `${SCHEMA_MARK} ${new Date().toISOString()}`
    await admin.query(`comment on schema ${s} is '${mark}'; comment on schema ${p} is '${mark}';`)
    for (const file of ['ledger-model.sql', ...files]) await admin.query(sql(readSql(file)))
  } catch (error) {
    await drop()
    throw error
  }
  return { s, p, sql, admin, drop }
}

/** Drops only schemas that match the run pattern and carry the test marker. */
export async function dropRunSchemas(client: pg.Client, names: string[]) {
  for (const name of names) {
    if (!RUN_SCHEMA.test(name)) throw new Error(`refusing to drop schema ${name}`)
    const { rows } = await client.query<{ mark: string | null }>(
      `select obj_description(oid, 'pg_namespace') as mark from pg_namespace where nspname = $1`,
      [name],
    )
    if (rows.length === 0) continue
    if (!rows[0]!.mark?.startsWith(SCHEMA_MARK))
      throw new Error(`schema ${name} has no test marker`)
    await client.query(`drop schema ${name} cascade`)
  }
}

export type Outcome = { kind: 'applied' | 'replay' | 'error'; code?: string; event?: number }

/** Runs one RPC call and classifies the result (applied / replay / error:SQLSTATE). */
export async function call(session: pg.Client, text: string): Promise<Outcome> {
  try {
    const { rows } = await session.query<{ r: string }>(`select ${text} as r`)
    const r = rows[0]!.r
    const event = Number(/event=(\d+)/.exec(r)?.[1])
    return { kind: r.startsWith('replay') ? 'replay' : 'applied', event }
  } catch (error) {
    return { kind: 'error', code: sqlstate(error) }
  }
}

export const label = (o: Outcome) => (o.kind === 'error' ? `error:${o.code}` : o.kind)

export function sqlstate(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === 'string') return code
  throw error
}

/** Resolves to 'ok' or the SQLSTATE the statement raised. */
export async function stateOf(session: pg.Client, text: string, values?: unknown[]) {
  try {
    await session.query(text, values)
    return 'ok'
  } catch (error) {
    return sqlstate(error)
  }
}

/** Waits until every given session is blocked by `blocker` (or by anyone if omitted). */
export async function waitUntilBlocked(observer: pg.Client, waiters: Session[], blocker?: Session) {
  const deadline = Date.now() + 10_000
  for (;;) {
    const { rows } = await observer.query<{ pid: number; blockers: number[] }>(
      'select pid, pg_blocking_pids(pid) as blockers from unnest($1::int[]) as pid',
      [waiters.map((w) => w.pid)],
    )
    const blocked = rows.filter((r) =>
      blocker ? r.blockers.includes(blocker.pid) : r.blockers.length > 0,
    )
    if (blocked.length === waiters.length) return
    if (Date.now() > deadline) {
      throw new Error(
        `sessions never blocked: ${waiters.map((w) => w.label).join(', ')} (${blocked.length}/${waiters.length})`,
      )
    }
    await new Promise((r) => setTimeout(r, 15))
  }
}

export async function closeAll(sessions: Session[]) {
  await Promise.allSettled(sessions.map((s) => s.end()))
}
