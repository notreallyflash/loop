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

export class TargetRefused extends Error {
  constructor(reason: string) {
    super(`Database tests refused to run: ${reason}`)
    this.name = 'TargetRefused'
  }
}

/** Parses and checks VERIFY_LOOP_DB_URL without contacting anything. */
export function targetUrl(): URL {
  const raw = process.env.VERIFY_LOOP_DB_URL
  if (!raw) {
    throw new TargetRefused(
      'VERIFY_LOOP_DB_URL is not set. Add it to .env.local, using the DB URL from ' +
        '`npx supabase status --workdir <verify_loop workdir>`.',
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
  // pg-connection-string copies query parameters into the connection config, and ?host= / ?port=
  // override the URL's own host and port. Nothing may redirect the connection: refuse them all.
  if (url.search !== '' || url.hash !== '') {
    throw new TargetRefused('VERIFY_LOOP_DB_URL must not carry query parameters or a fragment')
  }
  if (!LOOPBACK.has(url.hostname)) throw new TargetRefused('host must be the local loopback')
  if (Number(url.port) === LOOP_DB_PORT) throw new TargetRefused('port 55322 is the LOOP database')
  if (Number(url.port) !== VERIFY_PORT) throw new TargetRefused(`port must be ${VERIFY_PORT}`)
  if (url.pathname !== '/postgres') throw new TargetRefused('database must be "postgres"')
  return url
}

/**
 * The pg connection settings for a URL that targetUrl() accepted, built from the validated parts
 * only. Never pass the URL string to pg: its parser would re-derive the target itself.
 */
export function connectionConfig(url: URL) {
  return {
    host: url.hostname.replace(/^\[(.+)\]$/, '$1'), // [::1] -> ::1
    port: Number(url.port),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  }
}

/** A description safe to print: no user name or password. */
export const describeTarget = (url: URL) => `${url.hostname}:${url.port}${url.pathname}`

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
