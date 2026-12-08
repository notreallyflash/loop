/**
 * Applies, rehearses and reverts the inventory-ledger DRAFT migrations on the isolated
 * verify_loop database ONLY (port 55326). It never touches the LOOP database (55322).
 *
 *   node scripts/verify-ledger.ts status
 *   node scripts/verify-ledger.ts dry-run
 *   node scripts/verify-ledger.ts apply  --confirm-write=verify_loop
 *   node scripts/verify-ledger.ts revert --confirm-write=verify_loop --expect=<baseline digest>
 *
 * Needs VERIFY_LOOP_DB_URL in the environment. It is never printed and there is no fallback.
 *
 * Guards, in this order, before any SQL: the URL check (loopback, port 55326, 55322 refused by
 * name, database "postgres", and no query parameters: pg lets ?host= and ?port= override the
 * URL's own host and port); the drafts contain no top-level transaction control (a COMMIT inside
 * a draft would make the dry run persistent); Docker reports supabase_db_verify_loop as the only
 * container publishing 55326. Then, inside the connection: database and role "postgres", no
 * auth users, exactly one household, no items outside a dry-run transaction. Every mode that
 * writes repeats the Docker check immediately before each transaction and refuses unless the
 * database is in the state the mode expects.
 *
 * dry-run:  one transaction, always rolled back. Synthetic pre-ledger items (shaped like LOOP's
 *           data) -> part 0 -> precondition probes -> part 1 -> data, privilege, RLS, constraint and
 *           immutability checks -> backfill re-run -> revert -> catalog+data fingerprint must
 *           equal the pre-migration one. The database fingerprint must be unchanged afterwards.
 * apply:    part 0 (own transaction), then part 1 with structural checks (rolled back if any
 *           fails). Prints the baseline digest that `revert --expect` needs. If part 1 failed
 *           earlier (part 0 committed alone), a new apply resumes at part 1; the baseline digest
 *           is then the one the first apply printed.
 * revert:   the revert script in one transaction; commits only if the result's digest equals
 *           --expect, otherwise rolls back.
 */
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connect, sqlstate, type Session } from '../tests/db/harness.ts'
import { checkContainer, describeTarget, targetUrl } from '../tests/db/target.ts'

class Refused extends Error {}

const DRAFTS = new URL('../supabase/ledger-drafts/', import.meta.url)
const PART0 = { version: '20261207120000', name: 'item_status_written_off' }
const PART1 = { version: '20261207120100', name: 'inventory_ledger_foundation' }
const read = (file: string) => readFileSync(new URL(file, DRAFTS), 'utf8')
const PART0_SQL = read(`${PART0.version}_${PART0.name}.sql`)
const PART1_SQL = read(`${PART1.version}_${PART1.name}.sql`)
const REVERT_SQL = read('inventory_ledger_foundation.revert.sql')

/** Refuses a draft that could end the runner's transaction (a COMMIT would make a dry run persistent). */
function assertNoTransactionControl(name: string, sql: string) {
  const outside = sql
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, ' ') // dollar-quoted bodies (plpgsql has its own BEGIN/END)
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''")
  const hit =
    /(?:^|;)\s*(begin|commit|rollback|abort|end|savepoint|release|start\s+transaction|prepare\s+transaction|vacuum)\b/i.exec(
      outside,
    ) // statement-initial only: CASE ... END inside a statement is fine
  if (hit)
    throw new Refused(
      `${name} contains top-level "${hit[1]}": drafts must not control transactions`,
    )
}
const BASELINE_FILE = join(tmpdir(), 'loop-verify-ledger-baseline.txt')
const CONFIRM = '--confirm-write=verify_loop'

type Check = { name: string; ok: boolean; detail?: string }
const results: Check[] = []
const record = (name: string, ok: boolean, detail?: string) => results.push({ name, ok, detail })

// ------------------------------------------------------------------ guards and state

async function identity(c: Session, { allowItems = false } = {}) {
  const { rows } = await c.query<{
    db: string
    who: string
    users: string
    hh: string
    items: string
  }>(
    `select current_database() as db, current_user as who,
            (select count(*) from auth.users)::text as users,
            (select count(*) from public.households)::text as hh,
            (select count(*) from public.items)::text as items`,
  )
  const r = rows[0]!
  if (r.db !== 'postgres' || r.who !== 'postgres') throw new Refused('unexpected database or role')
  if (r.users !== '0') throw new Refused('auth.users is not empty: not verify_loop')
  if (r.hh !== '1') throw new Refused('expected exactly the one verify_loop household')
  if (!allowItems && r.items !== '0') throw new Refused('public.items holds data: not verify_loop')
}

type State = 'baseline' | 'part0' | 'applied' | 'partial'
async function ledgerState(c: Session): Promise<State> {
  const { rows } = await c.query<{ versions: string[] | null; private: boolean; events: boolean }>(
    `select (select array_agg(version order by version) from supabase_migrations.schema_migrations
              where version in ($1, $2)) as versions,
            exists (select 1 from pg_namespace where nspname = 'private') as private,
            to_regclass('public.inventory_events') is not null as events`,
    [PART0.version, PART1.version],
  )
  const r = rows[0]!
  const v = r.versions ?? []
  if (v.length === 0 && !r.private && !r.events) return 'baseline'
  if (v.length === 1 && v[0] === PART0.version && !r.private && !r.events) return 'part0'
  if (v.length === 2 && r.private && r.events) return 'applied'
  return 'partial'
}

// ------------------------------------------------------------------ fingerprint (rollback fidelity)

const USER_NS = `n.nspname in ('public', 'private')`
/** Every schema except PostgreSQL's own and the DB test suite's throwaway schemas (as in tests/db). */
const OUTSIDE_TESTS = `n.nspname !~ '^(pg_|loop_dbtest_)' and n.nspname <> 'information_schema'`

export type TriggerRow = {
  rel: string
  name: string
  internal: boolean
  def: string | null
  constraint_name: string | null
  constraint_rel: string | null
  other_rel: string | null
  fn: string
  type: number
  enabled: string
  deferrable: boolean
  initdeferred: boolean
  cols: string
  nargs: number
}

/**
 * PostgreSQL names the internal triggers behind a foreign key "RI_ConstraintTrigger_a_<oid>"
 * (referenced side) and "RI_ConstraintTrigger_c_<oid>" (referencing side), with the trigger's own
 * OID. Re-creating an identical foreign key therefore renames them. Only that generated number is
 * replaced; everything that gives the trigger its meaning stays in the line.
 */
export const RI_TRIGGER_NAME = /^RI_ConstraintTrigger_[ac]_\d+$/

export function triggerLine(t: TriggerRow): string {
  if (!t.internal) return `g ${t.def} enabled=${t.enabled}` // user triggers: full definition, exact name
  const generated = t.constraint_name !== null && RI_TRIGGER_NAME.test(t.name)
  const name = generated ? t.name.replace(/\d+$/, '<oid>') : t.name
  return (
    `gi ${t.rel} ${name} constraint=${t.constraint_rel ?? ''}.${t.constraint_name ?? ''}` +
    ` other=${t.other_rel ?? ''} fn=${t.fn} type=${t.type} enabled=${t.enabled}` +
    ` deferrable=${t.deferrable} initdeferred=${t.initdeferred} cols=${t.cols} nargs=${t.nargs}`
  )
}

export type ConstraintRow = {
  rel: string
  name: string
  type: string
  def: string
  deferrable: boolean
  deferred: boolean
  validated: boolean
}

/** pg_get_constraintdef carries columns, referenced table and columns, actions and MATCH type. */
export const constraintLine = (k: ConstraintRow) =>
  `c ${k.rel} ${k.name} ${k.type} ${k.def} deferrable=${k.deferrable} deferred=${k.deferred} validated=${k.validated}`

export function digestLines(input: string[]): { digest: string; lines: string[] } {
  const lines = [...input].sort()
  return { digest: createHash('sha256').update(lines.join('\n')).digest('hex'), lines }
}

/**
 * Catalog + data fingerprint for rollback fidelity. A superset of the DB test suite's
 * applicationFingerprint (tests/db/global-setup.ts, unchanged), built line by line so a mismatch
 * names the exact object, and with the generated RI trigger numbers normalised (triggerLine).
 */
async function fingerprint(c: Session): Promise<{ digest: string; lines: string[] }> {
  const { rows } = await c.query<{ x: string }>(`
    select x from (
      select 'n ' || n.nspname || ' owner=' || pg_get_userbyid(n.nspowner) || ' '
             || coalesce(array_to_string(n.nspacl, ','), '') as x
        from pg_namespace n where ${OUTSIDE_TESTS}
      union all
      select 'r ' || c.oid::regclass::text || ' ' || c.relkind::text || ' rls=' || c.relrowsecurity::text
             || ' force=' || c.relforcerowsecurity::text || ' opts=' || coalesce(array_to_string(c.reloptions, ','), '')
             || ' owner=' || pg_get_userbyid(c.relowner) || ' acl=' || coalesce(array_to_string(c.relacl, ','), '')
        from pg_class c join pg_namespace n on n.oid = c.relnamespace where ${OUTSIDE_TESTS}
      union all
      select 'a ' || a.attrelid::regclass::text || '.' || a.attname || ' #' || a.attnum::text || ' '
             || format_type(a.atttypid, a.atttypmod) || ' notnull=' || a.attnotnull::text
             || ' default=' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
             || ' acl=' || coalesce(array_to_string(a.attacl, ','), '')
        from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where ${USER_NS} and a.attnum > 0 and not a.attisdropped
      union all
      select 'i ' || pg_get_indexdef(i.indexrelid)
        from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
       where ${USER_NS}
      union all
      select 'p ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || permissive || ' '
             || array_to_string(roles, ',') || ' ' || cmd || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '')
        from pg_policies where schemaname !~ '^loop_dbtest_'
      union all
      select 'f ' || p.oid::regprocedure::text || ' returns ' || pg_get_function_result(p.oid)
             || ' lang=' || p.prolang::text || ' volatile=' || p.provolatile::text
             || ' owner=' || pg_get_userbyid(p.proowner) || ' src=' || md5(p.prosrc) || ' definer=' || p.prosecdef::text
             || ' config=' || coalesce(array_to_string(p.proconfig, ','), '')
             || ' acl=' || coalesce(array_to_string(p.proacl, ','), '')
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private', 'auth')
      union all
      select 'y ' || t.typnamespace::regnamespace::text || '.' || t.typname || ' ' || t.typtype::text
             || ' owner=' || pg_get_userbyid(t.typowner) || ' acl=' || coalesce(array_to_string(t.typacl, ','), '') || ' '
             || coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder)
                            from pg_enum e where e.enumtypid = t.oid), '')
        from pg_type t join pg_namespace n on n.oid = t.typnamespace
       where ${USER_NS} and t.typtype in ('e', 'd')
      union all
      select 'd ' || pg_get_userbyid(d.defaclrole) || ' ' || coalesce(d.defaclnamespace::regnamespace::text, '*')
             || ' ' || d.defaclobjtype::text || ' ' || coalesce(array_to_string(d.defaclacl, ','), '')
        from pg_default_acl d
      union all
      select 'u ' || pubname || ' ' || schemaname || '.' || tablename
        from pg_publication_tables where schemaname in ('public', 'private')
      union all
      select 'm ' || version || ' ' || coalesce(name, '') from supabase_migrations.schema_migrations
      union all
      select 'U auth.users ' || count(*)::text from auth.users
    ) s`)
  const { rows: constraints } = await c.query<ConstraintRow>(`
    select co.conrelid::regclass::text as rel, co.conname as name, co.contype::text as type,
           pg_get_constraintdef(co.oid) as def, co.condeferrable as deferrable,
           co.condeferred as deferred, co.convalidated as validated
      from pg_constraint co join pg_namespace n on n.oid = co.connamespace
     where ${USER_NS} and co.conrelid <> 0`)
  const { rows: triggers } = await c.query<TriggerRow>(`
    select t.tgrelid::regclass::text as rel, t.tgname as name, t.tgisinternal as internal,
           case when t.tgisinternal then null else pg_get_triggerdef(t.oid) end as def,
           co.conname as constraint_name, co.conrelid::regclass::text as constraint_rel,
           case when t.tgconstrrelid = 0 then null else t.tgconstrrelid::regclass::text end as other_rel,
           t.tgfoid::regprocedure::text as fn, t.tgtype::int as type, t.tgenabled::text as enabled,
           t.tgdeferrable as deferrable, t.tginitdeferred as initdeferred,
           t.tgattr::text as cols, t.tgnargs::int as nargs
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      left join pg_constraint co on co.oid = t.tgconstraint
     where ${OUTSIDE_TESTS}`)
  // Row contents of every public table, computed as tests/db/global-setup.ts does.
  const { rows: tables } = await c.query<{ name: string }>(
    `select quote_ident(tablename) as name from pg_tables where schemaname = 'public' order by 1`,
  )
  const data: string[] = []
  for (const { name } of tables) {
    const { rows: md5 } = await c.query<{ md5: string }>(
      `select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as md5 from public.${name} t`,
    )
    data.push(`rows public.${name} ${md5[0]!.md5}`)
  }
  return digestLines([
    ...rows.map((r) => r.x),
    ...constraints.map(constraintLine),
    ...triggers.map(triggerLine),
    ...data,
  ])
}

export function diff(before: string[], after: string[]) {
  const a = new Set(before)
  const b = new Set(after)
  return [
    ...before.filter((l) => !b.has(l)).map((l) => `  - ${l}`),
    ...after.filter((l) => !a.has(l)).map((l) => `  + ${l}`),
  ]
}

// ------------------------------------------------------------------ helpers

const sqlOf = (sql: string, marker: string) => {
  const start = sql.indexOf(`-- @${marker}-begin`)
  const end = sql.indexOf(`-- @${marker}-end`)
  if (start < 0 || end < start) throw new Error(`marker ${marker} not found`)
  return sql.slice(start, end)
}

/** Runs `sql` in a savepoint; passes if it fails with `code` (and message text, when given). */
async function expectError(
  c: Session,
  name: string,
  sql: string,
  code: string,
  text?: string | RegExp,
) {
  await c.query('savepoint probe')
  try {
    await c.query(sql)
    record(name, false, `expected ${code}, statement succeeded`)
  } catch (error) {
    const got = sqlstate(error)
    const message = error instanceof Error ? error.message : ''
    const ok =
      got === code &&
      (!text || (typeof text === 'string' ? message.includes(text) : text.test(message)))
    record(
      name,
      ok,
      ok
        ? undefined
        : `expected ${code}${text ? ` "${String(text)}"` : ''}, got ${got}: ${message}`,
    )
  } finally {
    await c.query('rollback to savepoint probe')
  }
}

async function expectRows(c: Session, name: string, sql: string, expected: string) {
  const { rows } = await c.query<{ v: string }>(sql)
  const got = String(rows[0]?.v)
  record(name, got === expected, got === expected ? undefined : `expected ${expected}, got ${got}`)
}

const AS_ROLE = (role: string, sub = '00000000-0000-4000-8000-00000000dead') =>
  `set local role ${role}; select set_config('request.jwt.claims', '{"sub":"${sub}","role":"${role}"}', true);`

// ------------------------------------------------------------------ fixtures (dry-run only)

const UNITS = [
  ...Array<string>(37).fill('piece'),
  ...Array<string>(9).fill('kg'),
  ...Array<string>(6).fill('tub'),
  ...Array<string>(4).fill('pack'),
  ...['bag', 'bottle', 'box', 'can', 'cup', 'g', 'jar', 'L'],
] // 64 items, the same unit mix as LOOP today
const QUANTITIES = ['1', '2', '0.5', '1.25', '3', '0.75', '6', '0.01']
const ACTIVE = 29 // 29 active, 35 closed, 53 priced (one at 0.000), as in LOOP today

type Fixture = { id: string; quantity: string; status: string; price: string | null }

async function insertFixtures(c: Session): Promise<Fixture[]> {
  const { rows: hh } = await c.query<{ id: string }>('select id from public.households')
  const fixtures: Fixture[] = []
  for (const [i, unit] of UNITS.entries()) {
    const status = i < ACTIVE ? 'active' : i % 2 === 0 ? 'used' : 'discarded'
    const price =
      i % 6 === 5 || i === 63 ? null : i === 7 ? '0.000' : (0.25 + (i % 9) * 0.375).toFixed(3)
    const { rows } = await c.query<{ id: string }>(
      `insert into public.items (household_id, name, quantity, unit, storage, purchase_price, status,
                                 added_at, status_changed_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7::public.item_status,
               now() - make_interval(days => 100 - $8::int),
               case when $7::public.item_status = 'active' then null else now() - make_interval(days => 100 - $8::int)
                                                      + make_interval(days => 1 + $8::int % 5) end,
               now() - make_interval(days => 100 - $8::int) + interval '1 hour')
       returning id`,
      [
        hh[0]!.id,
        `ledger fixture ${i}`,
        QUANTITIES[i % QUANTITIES.length],
        unit,
        ['fridge', 'freezer', 'pantry'][i % 3],
        price,
        status,
        i,
      ],
    )
    fixtures.push({ id: rows[0]!.id, quantity: QUANTITIES[i % QUANTITIES.length]!, status, price })
  }
  return fixtures
}

// ------------------------------------------------------------------ structural checks (dry-run + apply)

const OBJECTS = [
  'public.items',
  'public.units',
  'public.inventory_events',
  'public.effective_events',
  'private.mutation_requests',
]
const PRIVS = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
]
const EXPECTED: Record<string, Record<string, string[]>> = {
  anon: {},
  authenticated: {
    'public.items': ['SELECT', 'INSERT', 'UPDATE'],
    'public.units': ['SELECT'],
    'public.inventory_events': ['SELECT'],
    'public.effective_events': ['SELECT'],
    'private.mutation_requests': ['SELECT'],
  },
  service_role: {
    'public.items': ['SELECT', 'INSERT', 'UPDATE'],
    'public.units': ['SELECT'],
    'public.inventory_events': ['SELECT'],
    'public.effective_events': ['SELECT'],
  },
}

async function structuralChecks(c: Session) {
  const { rows } = await c.query<{ role: string; obj: string; priv: string; ok: boolean }>(
    `select r as role, o as obj, p as priv, has_table_privilege(r, o, p) as ok
       from unnest($1::text[]) r, unnest($2::text[]) o, unnest($3::text[]) p`,
    [Object.keys(EXPECTED), OBJECTS, PRIVS],
  )
  const wrong = rows.filter((r) => r.ok !== (EXPECTED[r.role]![r.obj] ?? []).includes(r.priv))
  record(
    'privilege matrix: anon / authenticated / service_role x 5 objects x 8 privileges',
    wrong.length === 0,
    wrong.map((r) => `${r.role} ${r.priv} ${r.obj} = ${r.ok}`).join('; ') || undefined,
  )

  await expectRows(
    c,
    'schema private: USAGE for authenticated only',
    `select string_agg(r || '=' || has_schema_privilege(r, 'private', 'USAGE')::text, ',' order by r) as v
       from unnest(array['anon', 'authenticated', 'service_role']) r`,
    'anon=false,authenticated=true,service_role=false',
  )
  await expectRows(
    c,
    'guard functions: no EXECUTE for API roles',
    `select bool_or(has_function_privilege(r, f, 'EXECUTE'))::text as v
       from unnest(array['anon', 'authenticated', 'service_role']) r,
            unnest(array['private.ledger_reject()', 'private.ledger_actor_guard()',
                         'private.mutation_requests_check_link()']) f`,
    'false',
  )
  await expectRows(
    c,
    'RLS enabled (units, events, requests) and forced (requests)',
    `select string_agg(c.oid::regclass::text || ':' || c.relrowsecurity::text || '/' || c.relforcerowsecurity::text,
                       ',' order by c.oid::regclass::text) as v
       from pg_class c where c.oid in ('public.units'::regclass, 'public.inventory_events'::regclass,
                                       'private.mutation_requests'::regclass)`,
    'inventory_events:true/false,private.mutation_requests:true/true,units:true/false',
  )
  await expectRows(
    c,
    'effective_events is security_invoker',
    `select (reloptions @> array['security_invoker=true'])::text as v from pg_class
      where oid = 'public.effective_events'::regclass`,
    'true',
  )
  await expectRows(
    c,
    'items: no DELETE policy',
    `select count(*)::text as v from pg_policies where tablename = 'items' and cmd = 'DELETE'`,
    '0',
  )
}

// ------------------------------------------------------------------ modes

async function dryRun(c: Session) {
  if ((await ledgerState(c)) !== 'baseline')
    throw new Refused('dry-run needs the pre-ledger baseline')
  const outer = await fingerprint(c)

  checkContainer()
  await c.query('begin')
  try {
    const fixtures = await insertFixtures(c)
    const { rows: before } = await c.query<Record<string, string>>(
      `select id, quantity::text as q, status::text as s, updated_at::text as u,
              status_changed_at::text as sc, added_at::text as a, purchase_price::text as p
         from public.items order by id`,
    )
    const preLedger = await fingerprint(c)

    await c.query(PART0_SQL)

    // Preconditions refuse data that cannot be backfilled honestly.
    const closed = fixtures.find((f) => f.status !== 'active')!
    const active = fixtures.find((f) => f.status === 'active')!
    await expectError(
      c,
      'precondition: closed item without status_changed_at',
      `update public.items set status_changed_at = null where id = '${closed.id}'; ${PART1_SQL}`,
      'P0001',
      'closed items without status_changed_at',
    )
    await expectError(
      c,
      'precondition: unknown unit',
      `update public.items set unit = 'dozen' where id = '${active.id}'; ${PART1_SQL}`,
      'P0001',
      'items.unit values missing from units',
    )
    await expectError(
      c,
      'precondition: future added_at',
      `update public.items set added_at = now() + interval '1 day' where id = '${active.id}'; ${PART1_SQL}`,
      'P0001',
      'inconsistent added_at',
    )

    await c.query(PART1_SQL)

    // ---- backfill
    const closedCount = fixtures.filter((f) => f.status !== 'active').length
    await expectRows(
      c,
      `backfill: ${fixtures.length} genesis + ${closedCount} closing events, all reconstructed, no requests`,
      `select count(*) filter (where seq = 1)::text || '+' || count(*) filter (where seq = 2)::text
              || ' ' || bool_and(reconstructed)::text || ' ' || bool_and(request_id is null)::text
              || ' ' || count(*) filter (where seq > 2)::text as v from public.inventory_events`,
      `${fixtures.length}+${closedCount} true true 0`,
    )
    const { rows: after } = await c.query<Record<string, string>>(
      `select i.id, i.quantity::text as q, i.initial_quantity::text as iq, i.version::text as v,
              (i.version_txid is null)::text as vt, i.updated_at::text as u, i.status_changed_at::text as sc,
              g.occurred_at::text as go, g.actor_id is null as ga,
              x.type::text as xt, x.occurred_at::text as xo, x.value_kwd::text as xv, x.allocated_after::text as xa
         from public.items i
         join public.inventory_events g on g.item_id = i.id and g.seq = 1
         left join public.inventory_events x on x.item_id = i.id and x.seq = 2
        order by i.id`,
    )
    const problems: string[] = []
    for (const [k, b] of before.entries()) {
      const a = after[k]!
      const isClosed = b.s !== 'active'
      const want = {
        q: isClosed ? '0.000' : Number(b.q).toFixed(3),
        iq: Number(b.q).toFixed(3),
        v: isClosed ? '2' : '1',
        vt: 'true',
        u: b.u,
        sc: b.sc ?? null,
        go: b.a,
        xt: isClosed ? (b.s === 'used' ? 'consumed' : 'discarded') : null,
        xo: isClosed ? b.sc : null,
        xv: isClosed ? (b.p ?? null) : null,
        xa: isClosed ? (b.p ?? null) : null,
      } as Record<string, string | null>
      for (const [field, value] of Object.entries(want)) {
        if ((a[field] ?? null) !== value)
          problems.push(`${b.id} ${field}: want ${value}, got ${a[field]}`)
      }
    }
    record(
      'backfill: quantities, versions, timestamps, closing type, value = price, updated_at preserved',
      problems.length === 0,
      problems.slice(0, 5).join('; ') || undefined,
    )
    await expectRows(
      c,
      'invariants Q1 Q2 Q4 V1′ V2 V3 hold for every item',
      `select count(*)::text as v
         from public.items i
         join lateral (select * from public.inventory_events e where e.item_id = i.id order by e.seq desc limit 1) l on true
         join lateral (select sum(quantity_delta) q, sum(initial_delta) iq, sum(value_kwd) filter (where type <> 'added') v
                         from public.inventory_events e where e.item_id = i.id) s on true
        where s.q <> i.quantity or s.iq <> i.initial_quantity
           or (l.remaining_after, l.initial_after, l.unit_after, l.price_after, l.status_after)
              is distinct from (i.quantity, i.initial_quantity, i.unit, i.purchase_price, i.status)
           or coalesce(l.allocated_after, 0) <> coalesce(s.v, 0)
           or (i.purchase_price is not null
               and i.purchase_price - l.allocated_after <> round(i.purchase_price * i.quantity / i.initial_quantity, 3))`,
      '0',
    )
    await expectRows(
      c,
      'effective_events lists exactly the closing events',
      `select count(*)::text as v from public.effective_events`,
      String(closedCount),
    )

    // ---- structure
    await structuralChecks(c)

    // ---- probes that write: all undone by rolling back to this savepoint
    await c.query('savepoint probes')
    const { rows: ev } = await c.query<{ id: string; item: string }>(
      `select id, item_id as item from public.inventory_events where seq = 2 limit 1`,
    )
    const { rows: other } = await c.query<{ id: string }>(
      `select id from public.inventory_events where item_id <> $1 and seq = 1 limit 1`,
      [ev[0]!.item],
    )
    const closingId = ev[0]!.id

    await expectError(
      c,
      'immutability: UPDATE event (owner) -> LP001',
      `update public.inventory_events set note = 'x' where id = '${closingId}'`,
      'LP001',
    )
    await expectError(
      c,
      'immutability: DELETE event (owner) -> LP001',
      `delete from public.inventory_events where id = '${closingId}'`,
      'LP001',
    )
    await expectError(
      c,
      'immutability: NULL an already-NULL actor -> LP001',
      `update public.inventory_events set actor_id = null where id = '${closingId}'`,
      'LP001',
    )
    await expectError(
      c,
      'immutability: TRUNCATE events (owner) -> LP001',
      `truncate public.inventory_events cascade`,
      'LP001',
    )
    await expectError(
      c,
      'immutability: TRUNCATE requests (owner) -> LP001',
      `truncate private.mutation_requests cascade`,
      'LP001',
    )
    await expectError(
      c,
      'immutability: TRUNCATE items (owner) -> LP001',
      `truncate public.items cascade`,
      'LP001',
    )

    await expectError(
      c,
      'constraint: added at seq > 1 -> 23514',
      `insert into public.inventory_events (household_id, item_id, seq, type, quantity_delta, initial_delta,
         remaining_after, initial_after, unit_after, status_after)
       select household_id, item_id, 99, 'added', 1, 1, 1, 1, unit_after, 'active'
         from public.inventory_events where id = '${closingId}'`,
      '23514',
    )
    await expectError(
      c,
      "constraint: reversal of another item's event -> 23503",
      `insert into public.inventory_events (household_id, item_id, seq, type, quantity_delta, initial_delta,
         reverses_event_id, remaining_after, initial_after, unit_after, status_after)
       select household_id, item_id, 3, 'reversal', initial_after, 0, '${other[0]!.id}', initial_after, initial_after,
              unit_after, 'active'
         from public.inventory_events where id = '${closingId}'`,
      '23503',
    )
    await expectError(
      c,
      'constraint: event for an item in another household -> 23503',
      `insert into public.inventory_events (household_id, item_id, seq, type, reason, quantity_delta, initial_delta,
         remaining_after, initial_after, unit_after, status_after)
       select gen_random_uuid(), item_id, 3, 'stock_adjusted', 'stock_count', initial_after, 0, initial_after,
              initial_after, unit_after, 'active'
         from public.inventory_events where id = '${closingId}'`,
      '23503',
    )
    await expectError(
      c,
      'constraint: request for a missing item -> 23503 at commit',
      `insert into private.mutation_requests (request_id, household_id, operation, fingerprint, item_id, item_version_after)
       select gen_random_uuid(), id, 'consume_item', '{}', gen_random_uuid(), 2 from public.households;
       set constraints private.mutation_requests_item_fkey immediate`,
      '23503',
    )
    await expectError(
      c,
      'constraint: remaining above initial -> 23514',
      `update public.items set quantity = initial_quantity + 1 where id = '${active.id}'`,
      '23514',
    )
    await expectError(
      c,
      'constraint: active item at quantity 0 (S1) -> 23514',
      `update public.items set quantity = 0 where id = '${active.id}'`,
      '23514',
    )
    await expectError(
      c,
      'constraint: unknown unit -> 23503',
      `update public.items set unit = 'dozen' where id = '${active.id}'`,
      '23503',
    )

    await c.query(`update public.items set name = name || ' (a)' where id = $1`, [active.id])
    await c.query(`update public.items set name = name || ' (b)', version = 99 where id = $1`, [
      active.id,
    ])
    await expectRows(
      c,
      'B5: two UPDATEs in one transaction -> +1, client version ignored, txid stored',
      `select version::text || ' ' || (version_txid = pg_current_xact_id())::text as v
         from public.items where id = '${active.id}'`,
      '2 true',
    )
    const b5 = fixtures.filter((f) => f.status === 'active')[1]!.id
    const versionOf = `select version::text as v from public.items where id = '${b5}'`
    await c.query(
      `savepoint b5a; update public.items set name = name where id = '${b5}'; release savepoint b5a`,
    )
    await c.query(`do $b5$ begin
                     update public.items set name = name where id = '${b5}';
                     perform 1 / 0;
                   exception when division_by_zero then null; end $b5$`)
    await c.query(`do $b5$ begin
                     update public.items set name = name where id = '${b5}';
                   exception when others then null; end $b5$`)
    await expectRows(
      c,
      'B5: released savepoint + EXCEPTION blocks (rolled back and not) -> still +1',
      versionOf,
      '2',
    )
    await c.query(`alter table public.items disable trigger items_touch;
                   update public.items set version_txid = '1'::xid8 where id = '${b5}';
                   alter table public.items enable trigger items_touch;
                   savepoint b5b; update public.items set name = name where id = '${b5}'; rollback to savepoint b5b`)
    await expectRows(
      c,
      'B5: write rolled back to a savepoint leaves the version unchanged',
      versionOf,
      '2',
    )
    await c.query(
      `update public.items set name = name, version_txid = '1'::xid8 where id = '${b5}'`,
    )
    await expectRows(
      c,
      'B5: a later transaction (simulated: stored txid differs) bumps once more; client txid ignored',
      `select version::text || ' ' || (version_txid = pg_current_xact_id())::text as v
         from public.items where id = '${b5}'`,
      '3 true',
    )
    await expectRows(
      c,
      'B5: INSERT sets version 1 and this transaction, whatever the client sent',
      `insert into public.items (household_id, name, unit, storage, quantity, initial_quantity, version, version_txid)
       select id, 'b5 insert', 'piece', 'pantry', 1, 1, 99, '5'::xid8 from public.households
       returning version::text || ' ' || (version_txid is not distinct from pg_current_xact_id())::text as v`,
      '1 true',
    )

    // add_item (B5 + B6): request claimed first, item inserted with the client's UUID, then the
    // genesis projection (an UPDATE in the same transaction) must not bump; LP024 must pass.
    const addedId = randomUUID()
    const LINK = 'private.mutation_requests_item_fkey, private.mutation_requests_link'
    const request = (item: string, after: number) =>
      `insert into private.mutation_requests (request_id, household_id, operation, fingerprint, item_id, item_version_after)
       select gen_random_uuid(), id, 'edit_item', '{}', '${item}', ${after} from public.households;`
    await c.query('savepoint add_item')
    try {
      await c.query(`insert into private.mutation_requests (request_id, household_id, operation, fingerprint, item_id, item_version_after)
                     select gen_random_uuid(), id, 'add_item', '{}', '${addedId}', 1 from public.households;
                     insert into public.items (id, household_id, name, unit, storage, quantity, initial_quantity)
                     select '${addedId}', id, 'b6 add', 'piece', 'pantry', 2, 2 from public.households;
                     update public.items set name = name where id = '${addedId}';
                     set constraints ${LINK} immediate`)
      await expectRows(
        c,
        'B5/B6: add_item = request, INSERT with client UUID, same-transaction projection -> version 1, LP024 passes',
        `select version::text || ' ' || (version_txid = pg_current_xact_id())::text as v
           from public.items where id = '${addedId}'`,
        '1 true',
      )
    } catch (error) {
      record('B5/B6: add_item flow', false, `${sqlstate(error)}: ${(error as Error).message}`)
    } finally {
      await c.query('rollback to savepoint add_item')
    }
    // `active` was written earlier in this transaction (version 2); `closed` was not (version 2, no txid).
    await c.query('savepoint edit_ok')
    try {
      await c.query(`${request(active.id, 2)} set constraints ${LINK} immediate`)
      record('LP024: request matching the version its transaction produced passes', true)
    } catch (error) {
      record(
        'LP024: matching request passes',
        false,
        `${sqlstate(error)}: ${(error as Error).message}`,
      )
    } finally {
      await c.query('rollback to savepoint edit_ok')
    }
    await expectError(
      c,
      'LP024: item_version_after differs from the item version -> LP024',
      `${request(active.id, 5)} set constraints ${LINK} immediate`,
      'LP024',
    )
    await expectError(
      c,
      'LP024: version matches but the item was not written in this transaction -> LP024',
      `${request(closed.id, 2)} set constraints ${LINK} immediate`,
      'LP024',
    )
    await expectError(
      c,
      'B5: a second request for the same item in one transaction -> 23505',
      `${request(active.id, 2)} ${request(active.id, 2)}`,
      '23505',
      'mutation_requests_item_txid_key',
    )

    await expectError(
      c,
      'authenticated: DELETE item -> 42501',
      `${AS_ROLE('authenticated')} delete from public.items where id = '${active.id}'`,
      '42501',
      'permission denied for table items',
    )
    await expectError(
      c,
      'authenticated: TRUNCATE items -> 42501',
      `${AS_ROLE('authenticated')} truncate public.items`,
      '42501',
      'permission denied for table items',
    )
    await expectError(
      c,
      'authenticated: INSERT event (no grant before part 2) -> 42501',
      `${AS_ROLE('authenticated')} insert into public.inventory_events (household_id, item_id, seq, type,
         quantity_delta, initial_delta, remaining_after, initial_after, unit_after, status_after)
       values (gen_random_uuid(), gen_random_uuid(), 2, 'consumed', -1, 0, 0, 1, 'piece', 'used')`,
      '42501',
      'permission denied for table inventory_events',
    )
    await expectError(
      c,
      'authenticated: UPDATE request -> 42501',
      `${AS_ROLE('authenticated')} update private.mutation_requests set operation = 'add_item'`,
      '42501',
      'permission denied for table mutation_requests',
    )
    await expectError(
      c,
      'service_role: read requests -> 42501 (no USAGE on private)',
      `${AS_ROLE('service_role')} select 1 from private.mutation_requests`,
      '42501',
      'permission denied for schema private',
    )
    await expectError(
      c,
      'anon: read units -> 42501',
      `${AS_ROLE('anon')} select 1 from public.units`,
      '42501',
      'permission denied for table units',
    )
    await expectError(
      c,
      'anon: read effective_events -> 42501',
      `${AS_ROLE('anon')} select 1 from public.effective_events`,
      '42501',
      /permission denied for (view|table) effective_events/,
    )

    await c.query(`savepoint rls; ${AS_ROLE('authenticated')}`)
    await expectRows(
      c,
      'RLS probes really run as authenticated',
      'select current_user::text as v',
      'authenticated',
    )
    await expectRows(
      c,
      'RLS: a non-member sees 0 events, 0 effective events, 0 requests',
      `select (select count(*) from public.inventory_events)::text || ' '
              || (select count(*) from public.effective_events)::text || ' '
              || (select count(*) from private.mutation_requests)::text as v`,
      '0 0 0',
    )
    await expectRows(
      c,
      'RLS: a non-member reads units',
      `select (count(*) > 0)::text as v from public.units`,
      'true',
    )
    await c.query('rollback to savepoint rls')
    await c.query('rollback to savepoint probes')

    // ---- backfill is re-runnable
    const inserts = sqlOf(PART1_SQL, 'backfill')
      .split(/;\s*\n/)
      .filter((s) => /insert into/i.test(s))
    let added = 0
    for (const statement of inserts) added += (await c.query(statement)).rowCount ?? 0
    record(
      'backfill: re-running adds 0 rows',
      added === 0 && inserts.length === 2,
      `${inserts.length} inserts, ${added} rows`,
    )

    // ---- revert restores the pre-ledger state exactly (with 64 data rows present)
    await c.query('savepoint revert')
    try {
      await c.query(REVERT_SQL)
      const reverted = await fingerprint(c)
      const changes = diff(preLedger.lines, reverted.lines)
      record(
        'revert: catalog + data fingerprint equals the pre-ledger state',
        changes.length === 0,
        changes.length ? `\n${changes.join('\n')}` : undefined,
      )
    } catch (error) {
      await c.query('rollback to savepoint revert')
      record(
        'revert: script runs with 64 items present',
        false,
        `${sqlstate(error)}: ${(error as Error).message}`,
      )
    }
  } finally {
    await c.query('rollback')
  }

  const after = await fingerprint(c)
  const leftover = diff(outer.lines, after.lines)
  record(
    'dry-run left the database unchanged',
    leftover.length === 0,
    leftover.join('\n') || undefined,
  )
}

async function apply(c: Session) {
  const state = await ledgerState(c)
  if (state !== 'baseline' && state !== 'part0')
    throw new Refused(`apply needs the pre-ledger baseline (state: ${state})`)
  const history = `insert into supabase_migrations.schema_migrations (version, name, statements)
                   values ($1, $2, array[$3])`

  if (state === 'part0') {
    console.info(
      'part 0 is already committed: resuming at part 1. Revert with the digest the first apply printed.',
    )
  } else {
    const baseline = await fingerprint(c)
    writeFileSync(BASELINE_FILE, baseline.lines.join('\n'))
    console.info(`baseline digest: ${baseline.digest}`)
    console.info(`baseline catalog lines saved for revert diffs: ${BASELINE_FILE}`)

    checkContainer()
    await c.query('begin')
    try {
      await c.query(PART0_SQL)
      await c.query(history, [PART0.version, PART0.name, PART0_SQL])
      await c.query('commit')
    } catch (error) {
      await c.query('rollback')
      throw error
    }
    record('part 0 committed (written_off)', true)
  }

  checkContainer()
  await c.query('begin')
  try {
    await c.query(PART1_SQL)
    await c.query(history, [PART1.version, PART1.name, PART1_SQL])
    await structuralChecks(c)
    if (results.some((r) => !r.ok)) {
      await c.query('rollback')
      record('part 1 rolled back: structural checks failed (part 0 stays committed)', false)
      return
    }
    await c.query('commit')
  } catch (error) {
    await c.query('rollback')
    throw error
  }
  record('part 1 committed (foundation)', true)
  console.info(`applied digest:  ${(await fingerprint(c)).digest}`)
}

async function revert(c: Session, expect: string) {
  if ((await ledgerState(c)) !== 'applied')
    throw new Refused('revert needs both ledger parts applied')
  checkContainer()
  await c.query('begin')
  try {
    await c.query(REVERT_SQL)
    const result = await fingerprint(c)
    if (result.digest !== expect) {
      await c.query('rollback')
      let detail = `digest ${result.digest} does not match --expect; rolled back`
      try {
        detail += `\n${diff(readFileSync(BASELINE_FILE, 'utf8').split('\n'), result.lines).join('\n')}`
      } catch {
        detail += ' (no saved baseline lines for a diff)'
      }
      record('revert restores the baseline exactly', false, detail)
      return
    }
    await c.query('commit')
  } catch (error) {
    await c.query('rollback')
    throw error
  }
  record('revert restores the baseline exactly (committed)', true)
}

// ------------------------------------------------------------------ main

async function main() {
  const [mode, ...flags] = process.argv.slice(2)
  // targetUrl() refuses a missing URL, any host but loopback, port 55322 by name, any port but
  // 55326, any database but postgres, and every query parameter or fragment (pg would let
  // ?host= / ?port= override the URL). connect() then uses only the validated parts. Never printed.
  const url = targetUrl()
  const confirmed = flags.includes(CONFIRM)
  const expect = flags.find((f) => f.startsWith('--expect='))?.slice('--expect='.length)

  if (!['status', 'dry-run', 'apply', 'revert'].includes(mode ?? '')) {
    throw new Refused(
      'usage: node scripts/verify-ledger.ts status | dry-run | apply | revert (see header)',
    )
  }
  if ((mode === 'apply' || mode === 'revert') && !confirmed)
    throw new Refused(`${mode} needs ${CONFIRM}`)
  if (mode === 'revert' && !/^[0-9a-f]{64}$/.test(expect ?? '')) {
    throw new Refused('revert needs --expect=<baseline digest printed by apply>')
  }

  assertNoTransactionControl('part 0', PART0_SQL)
  assertNoTransactionControl('part 1', PART1_SQL)
  assertNoTransactionControl('revert', REVERT_SQL)
  checkContainer() // before the first connection, not only before the first write

  const c = await connect(`ledger_${mode}`) // URL + Docker identity again + content checks
  try {
    await c.query(`set idle_in_transaction_session_timeout = '60s'`) // a stalled run releases its locks
    await identity(c)
    console.info(`[verify-ledger] ${mode} on verify_loop at ${describeTarget(url)}`)
    if (mode === 'status') {
      console.info(`state: ${await ledgerState(c)}\ndigest: ${(await fingerprint(c)).digest}`)
      return
    }
    if (mode === 'dry-run') await dryRun(c)
    if (mode === 'apply') await apply(c)
    if (mode === 'revert') await revert(c, expect!)
    await identity(c)
  } finally {
    await c.end()
    for (const r of results)
      console.info(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` — ${r.detail}` : ''}`)
    const failed = results.filter((r) => !r.ok).length
    if (results.length) console.info(`\n${results.length - failed}/${results.length} checks passed`)
    if (failed) process.exitCode = 1
  }
}

// Run only when executed directly, so the offline tests can import the pure fingerprint helpers.
const invoked =
  resolve(process.argv[1] ?? '').toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
if (invoked)
  main().catch((error: unknown) => {
    console.error(
      `[verify-ledger] ${error instanceof Refused ? 'refused' : 'failed'}: ${error instanceof Error ? error.message : String(error)}`,
    )
    process.exitCode = 1
  })
