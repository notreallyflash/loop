/**
 * The demo seed's rules, as pure logic over an injected store, so every refusal is tested
 * offline (tests/seed). scripts/seed-demo.ts wires it to the local Supabase API
 * (scripts/seed-store.ts).
 *
 * Safety rules:
 * - Target: .env.local is the only source. Every seed variable in the process environment must
 *   equal its .env.local value (a shell variable overriding the file is refused), then the
 *   target must pass checkCleanupTarget (loopback, port 55321, no 55322/55323/55326, no path or
 *   query, no publishable key) AND be exactly http://127.0.0.1:55321 with an sb_secret_ key.
 *   Hosted projects are refused: this script seeds the local demo only.
 * - Account: the demo email must be an @loop.test address that is not a test-run (lt-…--…) or
 *   legacy test (e2e-…, rls-…) email, and must match exactly one user.
 * - Household: the user's default household must exist, and its only member must be the demo
 *   user, as owner. Checked when planning, again before the first write and before the deletes.
 * - Fixtures: counts, every field against the schema's constraints and every category slug are
 *   validated before anything is written.
 * - Dry run unless `--apply` is given: a dry run reads only (no account update, no writes).
 * - `--shopping-only` (seedShoppingList, at the end of this file) replaces only the demo
 *   household's shopping_list_items, through a store that has no item or account methods.
 *
 * - Plan binding: an --apply run prints its plan first, then, before its first write, reads the
 *   account, household and existing rows again and refuses if anything was added, removed or
 *   changed since that plan (fail-closed: the deletion set is never wider than the printed
 *   plan). The plan has a fingerprint (planFingerprint); `--apply --expect-plan=<fingerprint>`
 *   from an earlier dry run also refuses unless this run's plan is the same, binding the apply to
 *   the plan a human reviewed in that separate command. Without it, only plan-vs-apply within
 *   the --apply invocation is guaranteed. Rows changed after the recheck (during the writes) are
 *   not deleted (only recorded ids are) and fail the final check instead.
 *
 * Replacement (not atomic; there is no transaction over the REST API without a schema change):
 * 1. record the ids of the household's existing items and shopping entries (= the plan's);
 * 2. insert the new items, then the new shopping entries, and check each returned set has the
 *    expected count and exactly the expected contents;
 * 3. only then delete the recorded old ids (scoped to the household), checking the counts;
 * 4. check the household now holds exactly the new rows.
 * Failure before step 3 deletes nothing: the old rows stay, and any rows already inserted stay
 * too, so the demo shows DUPLICATES until the seed is re-run with --apply (a re-run records old
 * and new rows alike as existing and replaces them all). A failure during step 3 (a short count,
 * or a store error part-way, SeedDeleteFailed, which says how many were deleted) is reported as
 * "deleted X of Y", the rest left as duplicates in the same way. The demo is never left empty by
 * a failed run.
 * Used and discarded items are deleted here on purpose: this is the demo reset, the one place
 * history is replaced rather than kept.
 */
import { createHash } from 'node:crypto'
import { addDays, format, subDays } from 'date-fns'
import { checkCleanupTarget, CleanupRefused } from '../tests/cleanup/cleanup.ts'
import {
  DEMO_ACCOUNT,
  DEMO_ACTIVE,
  DEMO_HISTORY,
  DEMO_SHOPPING,
  demoCredentials,
  type ActiveItem,
  type HistoryItem,
  type ShoppingEntry,
} from './demo-data.ts'

export class SeedRefused extends Error {
  constructor(reason: string) {
    super(`Seed refused: ${reason}`)
    this.name = 'SeedRefused'
  }
}

/**
 * Thrown by a store's chunked delete when a request fails part-way: `deleted` rows (earlier
 * chunks) are already gone, the other `requested - deleted` are not. The cause is kept for
 * debugging; the seed reports only its message.
 */
export class SeedDeleteFailed extends Error {
  readonly table: string
  readonly deleted: number
  readonly requested: number
  constructor(table: string, deleted: number, requested: number, cause: unknown) {
    super(
      `deleting from ${table} failed after ${deleted} of ${requested} rows were deleted: ${errorReason(cause)}`,
      { cause },
    )
    this.name = 'SeedDeleteFailed'
    this.table = table
    this.deleted = deleted
    this.requested = requested
  }
}

/** A short, secret-free reason for an error: its message, with any key-like token removed. */
export function errorReason(err: unknown): string {
  const raw =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : String(err)
  return raw.replace(/sb_(secret|publishable)_\S+|eyJ[\w-]+\.[\w.-]+/g, '[redacted]').slice(0, 200)
}

export const SEED_API_ORIGIN = 'http://127.0.0.1:55321'
/** Every variable the seed reads. Each must come from .env.local, unchanged. */
export const SEED_ENV_KEYS = [
  'VITE_SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'DEMO_EMAIL',
  'DEMO_PASSWORD',
] as const

export type SeedTarget = { url: string; secretKey: string; email: string; password: string }

/**
 * Resolves the seed's target from the parsed .env.local and the live process environment.
 * Messages never include a key or password.
 */
export function resolveSeedTarget(
  fileEnv: Record<string, string> | null,
  processEnv: Record<string, string | undefined>,
): SeedTarget {
  if (!fileEnv) throw new SeedRefused('.env.local could not be read')
  for (const key of SEED_ENV_KEYS) {
    const fromFile = fileEnv[key]
    const live = processEnv[key]
    if (live === fromFile) continue
    if (fromFile === undefined)
      throw new SeedRefused(`${key} is set in the environment but not in .env.local`)
    if (live === undefined)
      throw new SeedRefused(`${key} from .env.local is not loaded: run it as npm run seed:demo`)
    throw new SeedRefused(`${key} in the environment differs from .env.local (a shell override)`)
  }

  let target: { url: string; secretKey: string }
  try {
    target = checkCleanupTarget(fileEnv)
  } catch (err) {
    if (err instanceof CleanupRefused)
      throw new SeedRefused(err.message.replace(/^Cleanup refused: /, ''))
    throw err
  }
  if (target.url !== SEED_API_ORIGIN)
    throw new SeedRefused(`the API must be exactly ${SEED_API_ORIGIN}`)
  if (!target.secretKey.startsWith('sb_secret_'))
    throw new SeedRefused('SUPABASE_SECRET_KEY is not a local secret key (sb_secret_…)')

  const { email, password } = demoCredentials(fileEnv)
  checkDemoEmail(email)
  if (password.length < 8) throw new SeedRefused('the demo password is shorter than 8 characters')
  return { url: target.url, secretKey: target.secretKey, email, password }
}

const DEMO_EMAIL = /^[a-z0-9]+(?:[._-][a-z0-9]+)*@loop\.test$/
const TEST_EMAIL = [/^lt-\d{8}t\d{6}-[0-9a-f]{8}/, /--/, /^(e2e|rls)-/]

/** The demo email must be a plain @loop.test address, never a test account's. */
export function checkDemoEmail(email: string): void {
  const lower = email.toLowerCase()
  if (TEST_EMAIL.some((p) => p.test(lower)))
    throw new SeedRefused('the demo email looks like a test account, not the demo account')
  if (!DEMO_EMAIL.test(lower))
    throw new SeedRefused('the demo email must be a plain address @loop.test')
}

export const PLAN_FINGERPRINT = /^[0-9a-f]{16}$/

/**
 * `--apply`, `--dry-run` (the default), `--shopping-only` and `--expect-plan=<fingerprint>`,
 * each at most once; nothing else. `--apply` with `--dry-run` is refused, and so is
 * `--expect-plan` without `--apply` (it only guards an apply).
 */
export function parseSeedArgs(argv: readonly string[]): {
  apply: boolean
  shoppingOnly: boolean
  expectPlan: string | null
} {
  const seen = new Set<string>()
  let expectPlan: string | null = null
  for (const arg of argv) {
    const flag = arg.startsWith('--expect-plan=') ? '--expect-plan' : arg
    if (!['--apply', '--dry-run', '--shopping-only', '--expect-plan'].includes(flag))
      throw new SeedRefused(`unexpected argument ${JSON.stringify(arg)}`)
    if (seen.has(flag)) throw new SeedRefused(`${flag} given twice`)
    seen.add(flag)
    if (flag === '--expect-plan') {
      expectPlan = arg.slice('--expect-plan='.length)
      if (!PLAN_FINGERPRINT.test(expectPlan))
        throw new SeedRefused('--expect-plan must be the 16-hex-digit plan printed by a dry run')
    }
  }
  if (seen.has('--apply') && seen.has('--dry-run'))
    throw new SeedRefused('--apply and --dry-run together')
  if (expectPlan !== null && !seen.has('--apply'))
    throw new SeedRefused('--expect-plan is only used with --apply')
  return { apply: seen.has('--apply'), shoppingOnly: seen.has('--shopping-only'), expectPlan }
}

// ---------------------------------------------------------------------------------------------
// Fixtures

export const EXPECTED_COUNTS = { active: 18, history: 35, shopping: 5 } as const

export type Fixtures = {
  active: readonly ActiveItem[]
  history: readonly HistoryItem[]
  shopping: readonly ShoppingEntry[]
}
export const DEMO_FIXTURES: Fixtures = {
  active: DEMO_ACTIVE,
  history: DEMO_HISTORY,
  shopping: DEMO_SHOPPING,
}

export type ItemRow = {
  household_id: string
  created_by: string
  category_id: string
  name: string
  quantity: number
  unit: string
  storage: string
  date_type: string | null
  date: string | null
  purchase_price: number | null
  status: string
  added_at: string
  status_changed_at: string | null
}
export type ShoppingRow = {
  household_id: string
  created_by: string
  category_id: string
  name: string
  is_checked: boolean
}

const STORAGE = new Set(['fridge', 'freezer', 'pantry'])
const DATE_TYPES = new Set(['use_by', 'best_before', 'expiry'])
const STATUSES = new Set(['active', 'used', 'discarded'])
const decimals = (n: number) => (String(n).split('.')[1] ?? '').length
const validName = (name: unknown) =>
  typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 120

/** Problems with one item row against the schema's check constraints. */
function itemProblems(row: ItemRow): string[] {
  const p: string[] = []
  if (!validName(row.name)) p.push('name must be 1–120 characters')
  if (!(row.quantity > 0) || decimals(row.quantity) > 2) p.push('quantity must be > 0, 2 dp')
  if (row.unit.length < 1 || row.unit.length > 20) p.push('unit must be 1–20 characters')
  if (!STORAGE.has(row.storage)) p.push(`unknown storage ${row.storage}`)
  if ((row.date_type === null) !== (row.date === null)) p.push('date and date type must pair')
  if (row.date_type !== null && !DATE_TYPES.has(row.date_type))
    p.push(`unknown date type ${row.date_type}`)
  if (row.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) p.push('bad date')
  if (
    row.purchase_price !== null &&
    (!(row.purchase_price >= 0) || decimals(row.purchase_price) > 3)
  )
    p.push('price must be >= 0, 3 dp')
  if (!STATUSES.has(row.status)) p.push(`unknown status ${row.status}`)
  if ((row.status === 'active') !== (row.status_changed_at === null))
    p.push('only used/discarded items have a status change time')
  return p
}

/**
 * Resolves every category, builds every row and checks counts and fields. Throws, listing
 * every problem, before anything is written.
 */
export function buildSeedRows(
  fixtures: Fixtures,
  categories: readonly { id: string; slug: string }[],
  ids: { householdId: string; userId: string },
  today: Date,
): { items: ItemRow[]; shopping: ShoppingRow[] } {
  const problems: string[] = []
  const counts = {
    active: fixtures.active.length,
    history: fixtures.history.length,
    shopping: fixtures.shopping.length,
  }
  for (const k of Object.keys(EXPECTED_COUNTS) as (keyof typeof EXPECTED_COUNTS)[])
    if (counts[k] !== EXPECTED_COUNTS[k])
      problems.push(`${counts[k]} ${k} records, expected ${EXPECTED_COUNTS[k]}`)

  const bySlug = new Map<string, string>()
  for (const c of categories) {
    if (bySlug.has(c.slug)) problems.push(`category ${c.slug} is not unique`)
    bySlug.set(c.slug, c.id)
  }
  const cat = (slug: string, where: string) => {
    const id = bySlug.get(slug)
    if (!id) problems.push(`${where}: unknown category ${slug}`)
    return id ?? ''
  }
  const day = (offset: number) => format(addDays(today, offset), 'yyyy-MM-dd')
  const daysAgo = (n: number, hour: number) => {
    const d = subDays(today, n)
    d.setHours(hour, 0, 0, 0)
    return d.toISOString()
  }
  const base = { household_id: ids.householdId, created_by: ids.userId }

  const items: ItemRow[] = [
    ...fixtures.active.map(
      ([name, slug, quantity, unit, storage, date_type, offset, price, added]) => ({
        ...base,
        category_id: cat(slug, `active ${name}`),
        name,
        quantity,
        unit,
        storage,
        date_type,
        date: offset === null ? null : day(offset),
        purchase_price: price,
        status: 'active',
        added_at: daysAgo(added, 17),
        status_changed_at: null,
      }),
    ),
    ...fixtures.history.map(([name, slug, storage, price, status, ago]) => ({
      ...base,
      category_id: cat(slug, `history ${name}`),
      name,
      quantity: 1,
      unit: 'piece',
      storage,
      date_type: 'best_before',
      date: day(-ago + (status === 'used' ? 2 : -1)),
      purchase_price: price,
      status,
      added_at: daysAgo(ago + 6, 17),
      status_changed_at: daysAgo(ago, 20),
    })),
  ]
  items.forEach((row, i) => {
    for (const p of itemProblems(row)) problems.push(`item ${i + 1} (${row.name}): ${p}`)
  })

  const shopping = shoppingRows(fixtures.shopping, cat, base, problems)

  if (problems.length) throw new SeedRefused(`fixtures are invalid:\n  ${problems.join('\n  ')}`)
  return { items, shopping }
}

/** Builds and checks shopping rows, adding any problem to `problems`. */
function shoppingRows(
  entries: readonly ShoppingEntry[],
  cat: (slug: string, where: string) => string,
  base: { household_id: string; created_by: string },
  problems: string[],
): ShoppingRow[] {
  const rows = entries.map(([name, slug, is_checked]) => ({
    ...base,
    category_id: cat(slug, `shopping ${name}`),
    name,
    is_checked,
  }))
  rows.forEach((row, i) => {
    if (!validName(row.name)) problems.push(`shopping ${i + 1}: name must be 1–120 characters`)
    if (typeof row.is_checked !== 'boolean') problems.push(`shopping ${i + 1}: is_checked`)
  })
  const names = rows.map((r) => r.name.trim().toLowerCase())
  if (new Set(names).size !== names.length) problems.push('shopping names are not unique')
  return rows
}

/**
 * The shopping list alone: count, every category and every field validated, before any write.
 * The inventory fixtures are not read.
 */
export function buildShoppingRows(
  entries: readonly ShoppingEntry[],
  categories: readonly { id: string; slug: string }[],
  ids: { householdId: string; userId: string },
): ShoppingRow[] {
  const problems: string[] = []
  if (entries.length !== EXPECTED_COUNTS.shopping)
    problems.push(`${entries.length} shopping records, expected ${EXPECTED_COUNTS.shopping}`)
  const bySlug = new Map<string, string>()
  for (const c of categories) {
    if (bySlug.has(c.slug)) problems.push(`category ${c.slug} is not unique`)
    bySlug.set(c.slug, c.id)
  }
  const cat = (slug: string, where: string) => {
    const id = bySlug.get(slug)
    if (!id) problems.push(`${where}: unknown category ${slug}`)
    return id ?? ''
  }
  const rows = shoppingRows(
    entries,
    cat,
    { household_id: ids.householdId, created_by: ids.userId },
    problems,
  )
  if (problems.length)
    throw new SeedRefused(`shopping fixtures are invalid:\n  ${problems.join('\n  ')}`)
  return rows
}

// ---------------------------------------------------------------------------------------------
// Store and run

export type Membership = { userId: string; role: string }
export type StoredShoppingEntry = {
  id: string
  name: string
  is_checked: boolean
  category_id: string | null
}

/** What the seed reads and writes. The real one is the Supabase service-role API. */
export interface SeedStore {
  listUsers(): Promise<{ id: string; email: string | null | undefined }[]>
  createUser(email: string, password: string, displayName: string): Promise<string>
  setPassword(userId: string, password: string): Promise<void>
  defaultHouseholdOf(userId: string): Promise<string | null>
  household(householdId: string): Promise<{ id: string; name: string } | null>
  membersOf(householdId: string): Promise<Membership[]>
  predefinedCategories(): Promise<{ id: string; slug: string }[]>
  items(householdId: string): Promise<{ id: string; status: string }[]>
  shopping(householdId: string): Promise<StoredShoppingEntry[]>
  /** Inserts and returns the stored rows (id plus the compared columns). */
  insertItems(rows: ItemRow[]): Promise<(ItemRow & { id: string })[]>
  insertShopping(rows: ShoppingRow[]): Promise<(ShoppingRow & { id: string })[]>
  /** Deletes rows with these ids AND this household; returns how many were deleted. */
  deleteItems(householdId: string, ids: string[]): Promise<number>
  deleteShopping(householdId: string, ids: string[]): Promise<number>
}

/** The demo user's household, verified: it exists and the demo user is its sole owner. */
export async function verifyDemoHousehold(
  store: Pick<SeedStore, 'defaultHouseholdOf' | 'household' | 'membersOf'>,
  userId: string,
): Promise<{ id: string; name: string }> {
  const householdId = await store.defaultHouseholdOf(userId)
  if (!householdId) throw new SeedRefused('the demo user has no default household')
  const household = await store.household(householdId)
  if (!household) throw new SeedRefused('the demo user’s default household does not exist')
  const members = await store.membersOf(householdId)
  if (members.length !== 1 || members[0]!.userId !== userId)
    throw new SeedRefused(
      `the demo household has ${members.length} member(s); it must be the demo user alone`,
    )
  if (members[0]!.role !== 'owner')
    throw new SeedRefused('the demo user does not own its household')
  return household
}

/** The user with exactly this email, if any; two matches are refused. */
async function findDemoUser(store: Pick<SeedStore, 'listUsers'>, email: string) {
  const matches = (await store.listUsers()).filter(
    (u) => u.email?.toLowerCase() === email.toLowerCase(),
  )
  if (matches.length > 1) throw new SeedRefused('more than one user has the demo email')
  return matches[0]?.id ?? null
}

const itemKey = (r: ItemRow) =>
  JSON.stringify([
    r.household_id,
    r.created_by,
    r.category_id,
    r.name,
    Number(r.quantity),
    r.unit,
    r.storage,
    r.date_type,
    r.date,
    r.purchase_price === null ? null : Number(r.purchase_price),
    r.status,
  ])
const shoppingKey = (r: ShoppingRow) =>
  JSON.stringify([r.household_id, r.created_by, r.category_id, r.name, r.is_checked])
const sameMultiset = (a: string[], b: string[]) =>
  a.length === b.length && JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

/** A stored row as the plan saw it: stable id, the columns that matter, and a printable label. */
type Identity = { id: string; key: string; label: string }
const itemIdentity = (r: { id: string; status: string }): Identity => ({
  id: r.id,
  key: JSON.stringify([r.id, r.status]),
  label: `${r.id} (${r.status})`,
})
const shoppingIdentity = (r: StoredShoppingEntry): Identity => ({
  id: r.id,
  key: JSON.stringify([r.id, r.name, r.is_checked, r.category_id]),
  label: `${r.name}${r.is_checked ? ' (checked)' : ''}`,
})
const sortedKeys = (rows: readonly Identity[]) => rows.map((r) => r.key).sort()

/**
 * Fail-closed: the rows found at apply time must be exactly the rows the plan printed (same
 * ids, same compared columns). Anything added, removed or changed since is refused before any
 * write, so the deletion set is never wider than (or different from) the reviewed plan.
 */
function checkUnchanged(what: string, planned: readonly Identity[], now: readonly Identity[]) {
  const before = new Map(planned.map((r) => [r.id, r]))
  const after = new Map(now.map((r) => [r.id, r]))
  const added = now.filter((r) => !before.has(r.id))
  const removed = planned.filter((r) => !after.has(r.id))
  const changed = now.filter((r) => before.has(r.id) && before.get(r.id)!.key !== r.key)
  const duplicateIds = before.size !== planned.length || after.size !== now.length
  if (!added.length && !removed.length && !changed.length && !duplicateIds) return
  const list = (rows: Identity[]) => rows.map((r) => r.label).join(', ')
  const parts = [
    added.length && `${added.length} added (${list(added)})`,
    removed.length && `${removed.length} removed (${list(removed)})`,
    changed.length && `${changed.length} changed (${list(changed)})`,
    duplicateIds && 'repeated ids',
  ].filter(Boolean)
  throw new SeedRefused(
    `the demo ${what} changed between the plan and --apply: ${parts.join('; ')}. ` +
      'Nothing was inserted or deleted: run the dry run again, review it, then --apply',
  )
}

/**
 * A short, deterministic fingerprint of everything a plan decides: target, account, household,
 * the exact rows it would delete and the rows it would insert. A dry run prints it;
 * `--apply --expect-plan=<it>` refuses unless the apply's own plan has the same fingerprint, so
 * the apply is bound to the plan a human reviewed in an earlier command.
 */
export function planFingerprint(plan: unknown): string {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 16)
}

function checkExpectedPlan(expected: string | null | undefined, actual: string) {
  if (expected == null || expected === actual) return
  throw new SeedRefused(
    `the plan is ${actual}, not the expected ${expected}: the demo data (or the date) changed ` +
      'since that dry run. Nothing was written: review the new dry run, then --apply',
  )
}

/**
 * Deletes the recorded ids and checks the count. A short delete, or a store failure part-way
 * (SeedDeleteFailed carries how many were already deleted), is refused with how many of the
 * recorded rows went; the rest remain beside the new rows as duplicates until a re-run.
 */
async function deleteRecorded(
  del: (householdId: string, ids: string[]) => Promise<number>,
  householdId: string,
  ids: string[],
  what: string,
  remaining: (deleted: number | null) => Promise<string> = async () =>
    'the rest remain as duplicates',
): Promise<number> {
  if (!ids.length) return 0
  let deleted: number
  try {
    deleted = await del(householdId, ids)
  } catch (err) {
    const done = err instanceof SeedDeleteFailed ? err.deleted : null
    const reason = errorReason(err instanceof SeedDeleteFailed ? err.cause : err)
    throw new SeedRefused(
      `deleted ${done ?? 'an unknown number'} of ${ids.length} old ${what} before the delete ` +
        `failed (${reason}); ${await remaining(done)}: re-run with --apply`,
    )
  }
  if (deleted !== ids.length)
    throw new SeedRefused(
      `deleted ${deleted} of ${ids.length} old ${what}; ${await remaining(deleted)}: re-run with --apply`,
    )
  return deleted
}

export type SeedPlan = {
  target: string
  email: string
  userId: string | null
  household: { id: string; name: string } | null
  existing: { active: number; history: number; shopping: number }
  insert: { items: number; shopping: number; shoppingNames: string[] }
  /** planFingerprint of this plan: pass it back as --expect-plan with --apply. */
  fingerprint: string
}

export type SeedReport = SeedPlan & {
  applied: boolean
  inserted?: { items: number; shopping: number }
  deleted?: { items: number; shopping: number }
}

/**
 * Plans the seed and, with `apply`, carries it out. A dry run only reads. Every check that
 * can fail before a write runs before the first write.
 *
 * With apply, the rows to delete are exactly the rows this invocation's plan printed: the
 * account, household, items (id + status) and shopping entries (id, name, checked, category)
 * are read again before the first write and anything added, removed or changed since the plan
 * is refused (checkUnchanged). `expectPlan` (from `--expect-plan`) also binds the apply to the
 * fingerprint of an earlier dry run.
 */
export async function seedDemo(
  store: SeedStore,
  options: {
    target: SeedTarget
    apply: boolean
    expectPlan?: string | null
    today?: Date
    fixtures?: Fixtures
    log?: (line: string) => void
  },
): Promise<SeedReport> {
  const {
    target,
    apply,
    expectPlan = null,
    today = new Date(),
    fixtures = DEMO_FIXTURES,
    log = () => {},
  } = options

  // --- Plan: reads only.
  let userId = await findDemoUser(store, target.email)
  let household = userId ? await verifyDemoHousehold(store, userId) : null
  const categories = await store.predefinedCategories()
  // Validated now, with placeholders if the user does not exist yet; rebuilt with real ids.
  const plannedRows = buildSeedRows(
    fixtures,
    categories,
    { householdId: household?.id ?? 'new', userId: userId ?? 'new' },
    today,
  )
  const oldItems = household ? await store.items(household.id) : []
  const oldShopping = household ? await store.shopping(household.id) : []
  const plannedItems = oldItems.map(itemIdentity)
  const plannedShopping = oldShopping.map(shoppingIdentity)
  const fingerprint = planFingerprint({
    mode: 'full',
    target: target.url,
    email: target.email.toLowerCase(),
    userId,
    household: household?.id ?? null,
    delete: { items: sortedKeys(plannedItems), shopping: sortedKeys(plannedShopping) },
    insert: {
      items: plannedRows.items.map(itemKey).sort(),
      shopping: plannedRows.shopping.map(shoppingKey).sort(),
    },
  })

  const plan: SeedPlan = {
    target: target.url,
    email: target.email,
    userId,
    household,
    existing: {
      active: oldItems.filter((i) => i.status === 'active').length,
      history: oldItems.filter((i) => i.status !== 'active').length,
      shopping: oldShopping.length,
    },
    insert: {
      items: fixtures.active.length + fixtures.history.length,
      shopping: fixtures.shopping.length,
      shoppingNames: fixtures.shopping.map(([name]) => name),
    },
    fingerprint,
  }
  log(`Target:    ${plan.target}`)
  log(`Account:   ${plan.email} (${userId ?? 'does not exist: would be created'})`)
  log(
    `Household: ${household ? `${household.name} (${household.id}), demo user sole owner` : 'created with the account'}`,
  )
  log(
    `Existing:  ${plan.existing.active} active + ${plan.existing.history} history items, ${plan.existing.shopping} shopping entries`,
  )
  log(
    `Insert:    ${plan.insert.items} items, ${plan.insert.shopping} shopping entries (${plan.insert.shoppingNames.join(', ')})`,
  )
  log(
    `Delete:    the ${oldItems.length} existing items and ${oldShopping.length} shopping entries, after the inserts are verified`,
  )

  log(`Plan:      ${fingerprint}`)

  if (!apply) {
    log(
      `Dry run: nothing was written. Add --apply to seed (with --expect-plan=${fingerprint} ` +
        'to refuse if anything has changed since this plan).',
    )
    return { ...plan, applied: false }
  }

  // --- Apply. Nothing is written until the state matches the plan above.
  checkExpectedPlan(expectPlan, fingerprint)
  if ((await findDemoUser(store, target.email)) !== plan.userId)
    throw new SeedRefused(
      'the demo account changed between the plan and --apply. Nothing was written: run the dry run again',
    )
  if (!userId) {
    // The account is the one write before the check below; a new household holds no rows.
    userId = await store.createUser(target.email, target.password, DEMO_ACCOUNT.displayName)
    household = await verifyDemoHousehold(store, userId)
  } else {
    household = await verifyDemoHousehold(store, userId) // re-checked before the first write
    if (household.id !== plan.household?.id)
      throw new SeedRefused(
        'the demo household changed between the plan and --apply. Nothing was written: run the dry run again',
      )
  }
  const rows = buildSeedRows(fixtures, categories, { householdId: household.id, userId }, today)
  const recordedItems = await store.items(household.id)
  const recordedShopping = await store.shopping(household.id)
  checkUnchanged('items', plannedItems, recordedItems.map(itemIdentity))
  checkUnchanged('shopping entries', plannedShopping, recordedShopping.map(shoppingIdentity))
  const oldItemIds = recordedItems.map((r) => r.id)
  const oldShoppingIds = recordedShopping.map((r) => r.id)

  const newItems = await store.insertItems(rows.items)
  if (!sameMultiset(newItems.map(itemKey), rows.items.map(itemKey)))
    throw new SeedRefused(
      `the inserted items (${newItems.length}) do not match the ${rows.items.length} expected; ` +
        'nothing was deleted, so the demo now has duplicates: re-run with --apply',
    )
  const newShopping = await store.insertShopping(rows.shopping)
  if (!sameMultiset(newShopping.map(shoppingKey), rows.shopping.map(shoppingKey)))
    throw new SeedRefused(
      `the inserted shopping entries (${newShopping.length}) do not match the ${rows.shopping.length} expected; ` +
        'nothing was deleted, so the demo now has duplicates: re-run with --apply',
    )

  await verifyDemoHousehold(store, userId) // re-checked before the deletes
  const deletedItems = await deleteRecorded(
    (h, ids) => store.deleteItems(h, ids),
    household.id,
    oldItemIds,
    'items',
    async () =>
      `the rest${oldShoppingIds.length ? ` (and all ${oldShoppingIds.length} old shopping entries)` : ''} remain as duplicates`,
  )
  const deletedShopping = await deleteRecorded(
    (h, ids) => store.deleteShopping(h, ids),
    household.id,
    oldShoppingIds,
    'shopping entries',
  )

  const nowItems = (await store.items(household.id)).map((r) => r.id)
  const nowShopping = (await store.shopping(household.id)).map((r) => r.id)
  if (
    !sameMultiset(
      nowItems,
      newItems.map((r) => r.id),
    ) ||
    !sameMultiset(
      nowShopping,
      newShopping.map((r) => r.id),
    )
  )
    throw new SeedRefused('the demo household holds rows other than the ones just seeded')

  // Last, so a failed data replacement never touches the account: the existing user's
  // password is set to the configured demo password (as the seed has always done).
  if (plan.userId) await store.setPassword(userId, target.password)

  log(
    `Seeded: ${newItems.length} items and ${newShopping.length} shopping entries inserted; ${deletedItems} items and ${deletedShopping} entries replaced.`,
  )
  return {
    ...plan,
    userId,
    household,
    applied: true,
    inserted: { items: newItems.length, shopping: newShopping.length },
    deleted: { items: deletedItems, shopping: deletedShopping },
  }
}

// ---------------------------------------------------------------------------------------------
// Shopping-only mode

/** The only store methods shopping-only mode can reach: reads, plus shopping-list writes. */
export const SHOPPING_ONLY_METHODS = [
  'listUsers',
  'defaultHouseholdOf',
  'household',
  'membersOf',
  'predefinedCategories',
  'shopping',
  'insertShopping',
  'deleteShopping',
] as const
export type ShoppingSeedStore = Pick<SeedStore, (typeof SHOPPING_ONLY_METHODS)[number]>

/**
 * A store with ONLY the shopping-only methods: no item reads or writes, no account creation
 * or password change exist on it, so shopping-only mode cannot reach them even by mistake.
 */
export function shoppingOnlyStore(store: SeedStore): ShoppingSeedStore {
  const picked: Record<string, unknown> = {}
  for (const method of SHOPPING_ONLY_METHODS) picked[method] = store[method].bind(store)
  return picked as ShoppingSeedStore
}

const entryKey = (r: { name: string; category_id: string | null; is_checked: boolean }) =>
  JSON.stringify([r.name, r.category_id, r.is_checked])
const describeEntries = (rows: readonly { name: string; is_checked: boolean }[]) =>
  rows.map((r) => `${r.name}${r.is_checked ? ' (checked)' : ''}`).join(', ') || 'none'

export type ShoppingSeedReport = {
  applied: boolean
  target: string
  email: string
  userId: string
  household: { id: string; name: string }
  existing: StoredShoppingEntry[]
  planned: { name: string; is_checked: boolean }[]
  /** planFingerprint of this plan: pass it back as --expect-plan with --apply. */
  fingerprint: string
  inserted?: number
  deleted?: number
}

/**
 * Replaces ONLY the demo household's shopping list with the fixture. Never creates the
 * account, never changes it, never reads or writes items: the store it receives has no such
 * methods. Dry run unless `apply`.
 *
 * With apply: check `expectPlan` if given, re-check the account and household, read the list
 * again and refuse unless it is exactly the planned one (same ids, names, checked states and
 * categories: nothing added, removed or changed since the plan), insert the new entries and
 * check them (count and exact contents), re-verify the household, delete only the recorded
 * ids in that household, then check the list is exactly the fixture. A failed insert or check
 * deletes nothing (old entries kept, possibly with new ones as duplicates); a short or failed
 * delete is reported with the remaining duplicates. Re-running with --apply converges.
 */
export async function seedShoppingList(
  store: ShoppingSeedStore,
  options: {
    target: SeedTarget
    apply: boolean
    expectPlan?: string | null
    shopping?: readonly ShoppingEntry[]
    log?: (line: string) => void
  },
): Promise<ShoppingSeedReport> {
  const { target, apply, expectPlan = null, shopping = DEMO_SHOPPING, log = () => {} } = options

  // --- Plan: reads only.
  const userId = await findDemoUser(store, target.email)
  if (!userId)
    throw new SeedRefused('the demo user does not exist; shopping-only mode never creates it')
  let household = await verifyDemoHousehold(store, userId)
  const categories = await store.predefinedCategories()
  const rows = buildShoppingRows(shopping, categories, { householdId: household.id, userId })
  const existing = await store.shopping(household.id)
  const planned = rows.map(({ name, is_checked }) => ({ name, is_checked }))

  log('Mode:      shopping list only (inventory, account and household are not changed)')
  log(`Target:    ${target.url}`)
  log(`Account:   ${target.email} (${userId})`)
  log(`Household: ${household.name} (${household.id}), demo user sole owner`)
  log(`Existing:  ${existing.length} entries: ${describeEntries(existing)}`)
  log(`Insert:    ${rows.length} entries: ${describeEntries(planned)}`)
  log(`Delete:    the ${existing.length} existing entries, after the inserts are verified`)
  const fingerprint = planFingerprint({
    mode: 'shopping-only',
    target: target.url,
    email: target.email.toLowerCase(),
    userId,
    household: household.id,
    delete: sortedKeys(existing.map(shoppingIdentity)),
    insert: rows.map(shoppingKey).sort(),
  })
  log(`Plan:      ${fingerprint}`)
  const report: ShoppingSeedReport = {
    applied: apply,
    target: target.url,
    email: target.email,
    userId,
    household,
    existing,
    planned,
    fingerprint,
  }
  if (!apply) {
    log(
      `Dry run: nothing was written. Add --apply to replace the shopping list (with ` +
        `--expect-plan=${fingerprint} to refuse if anything has changed since this plan).`,
    )
    return report
  }

  // --- Apply: shopping_list_items of the verified household only. Nothing is written until
  // the account, household and list match the plan above.
  checkExpectedPlan(expectPlan, fingerprint)
  if ((await findDemoUser(store, target.email)) !== userId)
    throw new SeedRefused(
      'the demo account changed between the plan and --apply. Nothing was written: run the dry run again',
    )
  household = await verifyDemoHousehold(store, userId) // re-checked before the first write
  if (household.id !== report.household.id)
    throw new SeedRefused(
      'the demo household changed between the plan and --apply. Nothing was written: run the dry run again',
    )
  const before = await store.shopping(household.id)
  checkUnchanged('shopping list', existing.map(shoppingIdentity), before.map(shoppingIdentity))
  const oldIds = before.map((r) => r.id)
  log(`Recorded:  ${oldIds.length} existing entries, unchanged since the plan`)

  const inserted = await store.insertShopping(rows)
  if (!sameMultiset(inserted.map(shoppingKey), rows.map(shoppingKey)))
    throw new SeedRefused(
      `the inserted entries (${inserted.length}) do not match the ${rows.length} expected; ` +
        'no old entry was deleted: re-run with --apply',
    )

  await verifyDemoHousehold(store, userId) // re-checked before the deletes
  const recorded = new Set(oldIds)
  const deleted = await deleteRecorded(
    (h, ids) => store.deleteShopping(h, ids),
    household.id,
    oldIds,
    'entries',
    async (done) => {
      try {
        const left = (await store.shopping(household.id)).filter((r) => recorded.has(r.id))
        return `${left.length} remain as duplicates (${describeEntries(left)})`
      } catch {
        return done === null
          ? 'any not deleted remain as duplicates'
          : `${oldIds.length - done} remain as duplicates`
      }
    },
  )

  const after = await store.shopping(household.id)
  const expected = rows.map(entryKey)
  if (
    !sameMultiset(after.map(entryKey), expected) ||
    !sameMultiset(
      after.map((r) => r.id),
      inserted.map((r) => r.id),
    )
  )
    throw new SeedRefused(
      `the shopping list is not exactly the fixture afterwards: ${describeEntries(after)}`,
    )

  log(`Replaced:  ${deleted} old entries with ${inserted.length}: ${describeEntries(after)}`)
  return { ...report, applied: true, inserted: inserted.length, deleted }
}
