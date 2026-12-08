/**
 * Runs once around the database tests.
 *
 * Before: refuses any target but verify_loop, records a fingerprint of everything outside the
 * test schemas, and removes schemas left by an interrupted earlier run (marked, pattern-matched,
 * older than ten minutes).
 * After: fails the run if anything outside the test schemas changed (application schemas,
 * policies, functions, migration history, row contents of public tables, auth user count).
 */
import pg from 'pg'
import { RUN_SCHEMA, SCHEMA_MARK, dropRunSchemas } from './harness.ts'
import { connectionConfig, describeTarget, verifyTarget } from './target.ts'

const OUTSIDE_TESTS = `n.nspname !~ '^(pg_|loop_dbtest_)' and n.nspname <> 'information_schema'`

/** Catalog and data fingerprint of everything the tests must not touch. */
export async function applicationFingerprint(client: pg.Client): Promise<string> {
  const catalog = await client.query<{ md5: string }>(`
    select md5(string_agg(x, E'\\n' order by x)) as md5 from (
      select 'n ' || n.nspname as x from pg_namespace n where ${OUTSIDE_TESTS}
      union all
      select 'r ' || c.oid::regclass::text || ' ' || c.relkind::text || ' ' || c.relrowsecurity::text
             || ' ' || coalesce(array_to_string(c.relacl, ','), '')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${OUTSIDE_TESTS}
      union all
      select 'a ' || a.attrelid::regclass::text || ' ' || a.attname || ' '
             || format_type(a.atttypid, a.atttypmod)
        from pg_attribute a join pg_class c on c.oid = a.attrelid
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped
      union all
      select 'p ' || schemaname || '.' || tablename || ' ' || policyname || ' '
             || coalesce(qual, '') || ' ' || coalesce(with_check, '')
        from pg_policies where schemaname !~ '^loop_dbtest_'
      union all
      select 'f ' || p.oid::regprocedure::text || ' ' || md5(p.prosrc)
             || ' ' || coalesce(array_to_string(p.proacl, ','), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private', 'auth')
      union all
      select 't ' || t.tgrelid::regclass::text || ' ' || t.tgname || ' ' || t.tgenabled::text
        from pg_trigger t join pg_class c on c.oid = t.tgrelid
        join pg_namespace n on n.oid = c.relnamespace where ${OUTSIDE_TESTS}
      union all
      select 'm ' || version from supabase_migrations.schema_migrations
      union all
      select 'u ' || count(*)::text from auth.users
    ) s`)
  const tables = await client.query<{ name: string }>(
    `select quote_ident(tablename) as name from pg_tables where schemaname = 'public' order by 1`,
  )
  const parts = [catalog.rows[0]!.md5]
  for (const { name } of tables.rows) {
    const { rows } = await client.query<{ md5: string }>(
      `select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as md5 from public.${name} t`,
    )
    parts.push(`${name}:${rows[0]!.md5}`)
  }
  return parts.join(' ')
}

export default async function setup() {
  const url = await verifyTarget()
  console.info(`[db tests] target verified: verify_loop at ${describeTarget(url)}`)

  const open = async (name: string) => {
    const client = new pg.Client({ ...connectionConfig(url), application_name: name })
    await client.connect()
    return client
  }

  const client = await open('loop_dbtest_setup')
  let before: string
  try {
    const { rows } = await client.query<{ name: string; mark: string | null }>(
      `select nspname as name, obj_description(oid, 'pg_namespace') as mark
         from pg_namespace where nspname like 'loop\\_dbtest\\_%'`,
    )
    const cutoff = Date.now() - 10 * 60_000
    const stale = rows.filter((r) => {
      const created = Date.parse(r.mark?.slice(SCHEMA_MARK.length + 1) ?? '')
      return RUN_SCHEMA.test(r.name) && r.mark?.startsWith(SCHEMA_MARK) && created < cutoff
    })
    if (stale.length > 0) {
      console.info(
        `[db tests] removing ${stale.length} stale test schema(s): ${stale.map((r) => r.name).join(', ')}`,
      )
      await dropRunSchemas(
        client,
        stale.map((r) => r.name),
      )
    }
    before = await applicationFingerprint(client)
  } finally {
    await client.end()
  }

  return async function teardown() {
    const after = await open('loop_dbtest_teardown')
    try {
      const { rows } = await after.query<{ n: string }>(
        `select count(*)::text as n from pg_namespace where nspname like 'loop\\_dbtest\\_%'`,
      )
      if (rows[0]!.n !== '0')
        throw new Error(`[db tests] ${rows[0]!.n} test schema(s) were left behind`)
      if ((await applicationFingerprint(after)) !== before) {
        throw new Error('[db tests] something outside the test schemas changed during the run')
      }
      console.info('[db tests] application schemas unchanged; no test schemas left')
    } finally {
      await after.end()
    }
  }
}
