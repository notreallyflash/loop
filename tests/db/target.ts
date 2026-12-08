/**
 * Target guard for the database tests. They may only ever run against the isolated
 * `verify_loop` Supabase stack (database port 55326) — never the LOOP database (55322).
 *
 * The connection string comes from VERIFY_LOOP_DB_URL (.env.local or the environment);
 * it is never printed. Every check below must pass before any SQL is sent.
 */
import { execFileSync } from 'node:child_process'
import pg from 'pg'

export const VERIFY_PORT = 55326
export const VERIFY_PROJECT = 'verify_loop'
const LOOP_DB_PORT = 55322
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

/**
 * pg fills any setting the config leaves empty from PG* variables (PGOPTIONS can set any server
 * setting, PGPASSFILE picks a credentials file). Falsy config values do not block them, so the
 * only safe rule is that none may be set.
 *
 * NODE_PG_FORCE_NATIVE is different: pg reads it once, when the module is first imported, so this
 * check runs too late to stop the switch to the native (libpq) driver. Refusing it here only stops
 * a client from being created with that driver. (pg-native is not installed, so today the import
 * itself fails.)
 */
const PG_ENVIRONMENT = /^(PG|NODE_PG_)/i

type Target = Readonly<{
  host: string
  port: number
  database: string
  user: string
  password: string
  description: string
}>

/** Settings copied when targetUrl() accepted a URL. A URL object stays mutable, so its parts are copied. */
const accepted = new WeakMap<URL, Target>()

export class TargetRefused extends Error {
  constructor(reason: string) {
    super(`Database tests refused to run: ${reason}`)
    this.name = 'TargetRefused'
  }
}

/** Refuses to run while pg could take connection or session settings from the environment. */
function checkPgEnvironment(): void {
  const names = Object.keys(process.env)
    .filter((name) => PG_ENVIRONMENT.test(name))
    .sort()
  if (names.length > 0) {
    throw new TargetRefused(`unset ${names.join(', ')}: pg would read them into the connection`)
  }
}

/** The URL parser drops tabs, newlines and surrounding spaces, and reads an empty ? or # as none. */
const hasHiddenOrQueryCharacters = (raw: string) =>
  /[?#\s]/.test(raw) || [...raw].some((c) => c < ' ' || c === '\x7f')

const decodeCredential = (value: string, name: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new TargetRefused(`the ${name} in VERIFY_LOOP_DB_URL has a malformed percent-escape`)
  }
}

/** Parses and checks VERIFY_LOOP_DB_URL without contacting anything. */
export function targetUrl(): URL {
  checkPgEnvironment()
  const raw = process.env.VERIFY_LOOP_DB_URL
  if (!raw) {
    throw new TargetRefused(
      'VERIFY_LOOP_DB_URL is not set. Add it to .env.local, using the DB URL from ' +
        '`npx supabase status --workdir <verify_loop workdir>`.',
    )
  }
  // pg-connection-string copies query parameters into the connection config, and ?host= / ?port=
  // override the URL's own host and port. Checked on the raw text, so that what is validated is
  // exactly what was written: even an empty query or fragment is refused.
  if (hasHiddenOrQueryCharacters(raw)) {
    throw new TargetRefused(
      'VERIFY_LOOP_DB_URL must not contain "?", "#", spaces or control characters',
    )
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new TargetRefused('VERIFY_LOOP_DB_URL is not a valid URL')
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new TargetRefused('VERIFY_LOOP_DB_URL must be a postgresql:// URL')
  }
  if (!LOOPBACK.has(url.hostname)) throw new TargetRefused('host must be the local loopback')
  if (Number(url.port) === LOOP_DB_PORT) throw new TargetRefused('port 55322 is the LOOP database')
  if (Number(url.port) !== VERIFY_PORT) throw new TargetRefused(`port must be ${VERIFY_PORT}`)
  if (url.pathname !== '/postgres') throw new TargetRefused('database must be "postgres"')
  const user = decodeCredential(url.username, 'user name')
  const password = decodeCredential(url.password, 'password')
  // An empty one would be filled by pg from the OS user name or a pgpass file.
  if (!user || !password) {
    throw new TargetRefused('VERIFY_LOOP_DB_URL must give both a user name and a password')
  }
  accepted.set(
    url,
    Object.freeze({
      host: url.hostname.replace(/^\[(.+)\]$/, '$1'), // [::1] -> ::1
      port: VERIFY_PORT,
      database: 'postgres',
      user,
      password,
      description: `${url.hostname}:${url.port}${url.pathname}`,
    }),
  )
  return url
}

const acceptedTarget = (url: URL): Target => {
  const target = accepted.get(url)
  if (!target) throw new TargetRefused('the URL did not come from targetUrl()')
  return target
}

/**
 * The pg connection settings for a URL that targetUrl() accepted, as copied when it was accepted.
 * Never pass the URL string to pg: its parser would re-derive the target itself.
 *
 * Caller contract: pass the result straight into `new pg.Client({ ...connectionConfig(url), … })`
 * in the same expression. pg reads PG* variables when the client is constructed, so the
 * environment check below only holds if nothing can run in between (no await, no stored config).
 */
export function connectionConfig(url: URL) {
  const { host, port, database, user, password } = acceptedTarget(url)
  checkPgEnvironment() // pg reads the environment again when the client is created
  return { host, port, database, user, password }
}

/** A description safe to print: no user name or password. */
export const describeTarget = (url: URL) => acceptedTarget(url).description

/** Confirms that the only container publishing the port belongs to the verify_loop project. */
export function checkContainer(): void {
  let out: string
  try {
    out = execFileSync(
      'docker',
      [
        'ps',
        '--filter',
        `publish=${VERIFY_PORT}`,
        '--format',
        '{{.Names}}|{{.Label "com.supabase.cli.project"}}',
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch {
    throw new TargetRefused('could not ask Docker which container publishes the port')
  }
  const rows = out.trim().split(/\r?\n/).filter(Boolean)
  if (rows.length !== 1 || rows[0] !== `supabase_db_${VERIFY_PROJECT}|${VERIFY_PROJECT}`) {
    throw new TargetRefused(
      `port ${VERIFY_PORT} is not published by supabase_db_${VERIFY_PROJECT} alone (found: ${rows.join(', ') || 'none'})`,
    )
  }
}

/** Checks the database content that distinguishes verify_loop from LOOP. */
export async function checkDatabase(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ db: string; users: string; demo: string }>(
    `select current_database() as db,
            (select count(*) from auth.users)::text as users,
            (select count(*) from public.households)::text as demo`,
  )
  const row = rows[0]
  if (row?.db !== 'postgres') throw new TargetRefused('unexpected database name')
  // verify_loop holds no accounts; LOOP holds the demo data.
  if (row.users !== '0') throw new TargetRefused('auth.users is not empty (not verify_loop)')
  if (Number(row.demo) > 1)
    throw new TargetRefused('public.households holds data (not verify_loop)')
}

/** Runs every guard. Throws TargetRefused before anything is changed. */
export async function verifyTarget(): Promise<URL> {
  const url = targetUrl()
  checkContainer()
  const client = new pg.Client({ ...connectionConfig(url), application_name: 'loop_dbtest_guard' })
  await client.connect()
  try {
    await checkDatabase(client)
  } finally {
    await client.end()
  }
  return url
}
