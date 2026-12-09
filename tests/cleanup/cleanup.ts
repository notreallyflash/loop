/**
 * Run-scoped cleanup of the accounts and households one test run created. Pure logic over an
 * injected store, so every refusal is unit-tested without a database (tests/cleanup).
 * scripts/test-cleanup.ts and the RLS suites' afterAll wire it to the local Supabase API
 * (tests/cleanup/supabase-store.ts).
 *
 * Safety rules:
 * - Only the local LOOP API (loopback, port 55321) is accepted as a target.
 * - Only users whose email was made for exactly the given run ID (see tests/support/test-run.ts).
 *   Never a prefix match, never "all test users", never a previous run unless named explicitly.
 * - Every household a matched user is a member of is checked, not only its default one. A user
 *   is cleaned up only if EVERY one of its households is provably this user's alone:
 *     - not a household of the demo user (membership or default),
 *     - exactly one member, this user, with the `owner` role that sign-up gives,
 *     - no other account has it as its default household.
 *   One ineligible household keeps the user and all of its households: nothing partial.
 * - Its default household, if set, must be one of the households it is a member of.
 * - Dry run unless `--apply` is given. With --apply, every check is repeated immediately before
 *   each delete (each household, then the user), and the first failure stops the run.
 * - The user is deleted only once it has no household and no default household left, so no
 *   household can be orphaned by deleting it.
 *
 * Deletion order per user, from supabase/migrations/20261206000000_init.sql:
 * 1. Each of the user's households (`households`). ON DELETE CASCADE removes its household_members,
 *    items, shopping_list_items and custom categories; profiles.default_household_id is SET NULL.
 *    Done first, while the membership still proves whose household it is: households have no
 *    owner column, so deleting the user first would cascade the membership away and leave a
 *    household nobody can attribute.
 * 2. The auth user (Auth admin API). ON DELETE CASCADE removes its profile; created_by on items
 *    and shopping_list_items is SET NULL.
 * No delete triggers exist on these tables (the only trigger is `before update` on items).
 */
import { emailBelongsToRun, isRunId } from '../support/test-run.ts'

export const LOOP_API_PORT = 55321
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
const OTHER_LOCAL_PORTS: Record<number, string> = {
  55322: 'the LOOP database (use the API, never the database directly)',
  55323: 'Supabase Studio',
  55326: 'the verification database',
}
export const DEFAULT_MAX_USERS = 50

export class CleanupRefused extends Error {
  constructor(reason: string) {
    super(`Cleanup refused: ${reason}`)
    this.name = 'CleanupRefused'
  }
}

/** Checks the target before any client is created. Never includes the key in a message. */
export function checkCleanupTarget(env: Record<string, string | undefined>): {
  url: string
  secretKey: string
} {
  const raw = env.VITE_SUPABASE_URL
  const secretKey = env.SUPABASE_SECRET_KEY
  if (!raw) throw new CleanupRefused('VITE_SUPABASE_URL is not set')
  if (/[\s?#@]/.test(raw) || [...raw].some((c) => c < ' ' || c === '\x7f'))
    throw new CleanupRefused('the API URL must not contain spaces, "?", "#" or "@"')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new CleanupRefused('the API URL is not a valid URL')
  }
  if (url.protocol !== 'http:') throw new CleanupRefused('the API URL must be local http://')
  if (!LOOPBACK.has(url.hostname)) throw new CleanupRefused('the API host must be the loopback')
  const port = Number(url.port)
  if (OTHER_LOCAL_PORTS[port])
    throw new CleanupRefused(`port ${port} is ${OTHER_LOCAL_PORTS[port]}`)
  if (port !== LOOP_API_PORT) throw new CleanupRefused(`the API port must be ${LOOP_API_PORT}`)
  if (url.pathname !== '/') throw new CleanupRefused('the API URL must not have a path')
  if (!secretKey) throw new CleanupRefused('SUPABASE_SECRET_KEY is not set')
  if (secretKey.startsWith('sb_publishable_'))
    throw new CleanupRefused('SUPABASE_SECRET_KEY holds a publishable key')
  return { url: url.origin, secretKey }
}

export type CleanupArgs = { runId: string; apply: boolean }

/** `--run <id>` exactly once, optional `--apply`; anything else is refused. */
export function parseCleanupArgs(argv: readonly string[]): CleanupArgs {
  let runId: string | undefined
  let apply = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--apply') {
      if (apply) throw new CleanupRefused('--apply given twice')
      apply = true
    } else if (arg === '--run') {
      if (runId !== undefined) throw new CleanupRefused('--run given twice: one run at a time')
      runId = argv[++i]
      if (!isRunId(runId))
        throw new CleanupRefused('--run needs a run ID like lt-20261208t153012-1a2b3c4d')
    } else {
      throw new CleanupRefused(`unknown argument ${JSON.stringify(arg)}`)
    }
  }
  if (runId === undefined) throw new CleanupRefused('--run <run ID> is required')
  return { runId, apply }
}

export type CleanupUser = { id: string; email: string | null | undefined }
export type Membership = { userId: string; role: string }

/**
 * What cleanup reads and deletes. The real one is the Supabase service-role API
 * (tests/cleanup/supabase-store.ts); each method is one exact-match query.
 */
export interface CleanupStore {
  /** Every auth user (Auth admin API, all pages). Run matching is done here, not in the query. */
  listUsers(): Promise<CleanupUser[]>
  /** One auth user by id, or null if it no longer exists. */
  getUser(userId: string): Promise<CleanupUser | null>
  /** household_members where user_id = userId: every household the user is a member of. */
  householdsOf(userId: string): Promise<string[]>
  /** profiles.default_household_id where id = userId, or null. */
  defaultHouseholdOf(userId: string): Promise<string | null>
  /** household_members where household_id = householdId: every member and its role. */
  membersOf(householdId: string): Promise<Membership[]>
  /** profiles where default_household_id = householdId: every account defaulting to it. */
  defaultUsersOf(householdId: string): Promise<string[]>
  /** Deletes households where id = householdId; returns how many rows were deleted. */
  deleteHousehold(householdId: string): Promise<number>
  /** Deletes one auth user (Auth admin API). */
  deleteUser(userId: string): Promise<void>
}

/** One household as planned: its members with roles, and the accounts defaulting to it. */
export type HouseholdState = { members: Membership[]; defaultUsers: string[] }

/**
 * Everything about a user's households that cleanup depends on, read in one place. The plan
 * keeps the one it approved; apply compares the live one against it before every delete.
 */
export type UserSnapshot = {
  /** Every household the user is a member of, sorted. */
  households: string[]
  defaultHousehold: string | null
  state: Record<string, HouseholdState>
}

export type PlannedUser = { id: string; email: string } & UserSnapshot

/** Reads a user's snapshot in a canonical (sorted) form, so two can be compared exactly. */
export async function readSnapshot(store: CleanupStore, userId: string): Promise<UserSnapshot> {
  const households = [...(await store.householdsOf(userId))].sort()
  const defaultHousehold = await store.defaultHouseholdOf(userId)
  const state: Record<string, HouseholdState> = {}
  for (const household of households) {
    const members = [...(await store.membersOf(household))].sort((a, b) =>
      a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
    )
    const defaultUsers = [...(await store.defaultUsersOf(household))].sort()
    state[household] = {
      members: members.map(({ userId, role }) => ({ userId, role })),
      defaultUsers,
    }
  }
  return { households, defaultHousehold, state }
}

/** What the snapshot must be once `deleted` households are gone (their cascades included). */
function expectedSnapshot(user: PlannedUser, deleted: ReadonlySet<string>): UserSnapshot {
  const households = user.households.filter((h) => !deleted.has(h))
  return {
    households,
    defaultHousehold:
      user.defaultHousehold && deleted.has(user.defaultHousehold) ? null : user.defaultHousehold,
    state: Object.fromEntries(households.map((h) => [h, user.state[h]!])),
  }
}

/** Refuses any difference between the expected and the live snapshot, naming the first one. */
function compareSnapshots(email: string, expected: UserSnapshot, live: UserSnapshot) {
  const since = 'since the plan was made'
  for (const h of live.households)
    if (!expected.households.includes(h))
      throw new CleanupRefused(`${email} joined household ${h} ${since}`)
  for (const h of expected.households)
    if (!live.households.includes(h))
      throw new CleanupRefused(`${email} left household ${h} ${since}`)
  if (live.defaultHousehold !== expected.defaultHousehold)
    throw new CleanupRefused(`${email} has a different default household ${since}`)
  for (const h of expected.households)
    if (JSON.stringify(live.state[h]) !== JSON.stringify(expected.state[h]))
      throw new CleanupRefused(
        `${email}: household ${h} changed members, roles or default users ${since}`,
      )
}

export type CleanupPlan = {
  runId: string
  demoUserId: string
  users: PlannedUser[]
  refused: { email: string; reason: string }[]
  demoHouseholds: string[]
}

/** Every household the demo user is a member of or defaults to. */
async function demoHouseholdsOf(store: CleanupStore, demoUserId: string): Promise<Set<string>> {
  const households = new Set(await store.householdsOf(demoUserId))
  const demoDefault = await store.defaultHouseholdOf(demoUserId)
  if (demoDefault) households.add(demoDefault)
  return households
}

/** Works out what would be deleted for one run. Reads only. */
export async function planCleanup(
  store: CleanupStore,
  options: { runId: string; demoEmail: string; maxUsers?: number },
): Promise<CleanupPlan> {
  const { runId, demoEmail, maxUsers = DEFAULT_MAX_USERS } = options
  if (!isRunId(runId)) throw new CleanupRefused('not a valid run ID')

  const users = await store.listUsers()
  const demo = users.find((u) => u.email?.toLowerCase() === demoEmail.toLowerCase())
  if (!demo)
    throw new CleanupRefused('the demo user was not found, so its household cannot be protected')
  const demoHouseholds = await demoHouseholdsOf(store, demo.id)

  const runUsers = users.filter((u) => emailBelongsToRun(u.email, runId))
  if (runUsers.some((u) => u.id === demo.id))
    throw new CleanupRefused('the demo user matched the run')
  if (runUsers.length > maxUsers)
    throw new CleanupRefused(
      `${runUsers.length} users matched, more than the ${maxUsers} one run creates`,
    )

  const plan: CleanupPlan = {
    runId,
    demoUserId: demo.id,
    users: [],
    refused: [],
    demoHouseholds: [...demoHouseholds],
  }
  for (const user of runUsers) {
    const email = user.email!
    const snapshot = await readSnapshot(store, user.id)
    const reason = await userRefusal(store, user.id, snapshot.households, demoHouseholds)
    if (reason) plan.refused.push({ email, reason })
    else plan.users.push({ id: user.id, email, ...snapshot })
  }
  return plan
}

/**
 * Why one household must not be deleted as this user's, or undefined if it is provably the
 * user's alone. Used when planning and again immediately before the household is deleted.
 */
async function householdRefusal(
  store: CleanupStore,
  userId: string,
  household: string,
  demoHouseholds: ReadonlySet<string>,
): Promise<string | undefined> {
  if (demoHouseholds.has(household)) return `household ${household} belongs to the demo user`
  const members = await store.membersOf(household)
  if (members.length === 0) return `household ${household} has no members to prove whose it is`
  if (members.some((m) => m.userId !== userId) || members.length !== 1)
    return `household ${household} has other members`
  if (members[0]!.role !== 'owner') return `household ${household} is not owned by this user`
  const defaultUsers = await store.defaultUsersOf(household)
  if (defaultUsers.some((id) => id !== userId))
    return `household ${household} is another account's default household`
  return undefined
}

/** Why a user's records must not be deleted, or undefined if they may be. All or nothing. */
async function userRefusal(
  store: CleanupStore,
  userId: string,
  households: readonly string[],
  demoHouseholds: ReadonlySet<string>,
): Promise<string | undefined> {
  const defaultHousehold = await store.defaultHouseholdOf(userId)
  if (defaultHousehold && !households.includes(defaultHousehold))
    return 'its default household is not one it belongs to'
  for (const household of households) {
    const reason = await householdRefusal(store, userId, household, demoHouseholds)
    if (reason) return reason
  }
  return undefined
}

/** The user still exists with the same email, and that email still belongs to the run. */
async function checkUserUnchanged(store: CleanupStore, user: PlannedUser, runId: string) {
  if (!emailBelongsToRun(user.email, runId))
    throw new CleanupRefused(`${user.email} does not belong to run ${runId}`)
  const current = await store.getUser(user.id)
  if (!current) throw new CleanupRefused(`${user.email} no longer exists`)
  if (current.email?.toLowerCase() !== user.email.toLowerCase())
    throw new CleanupRefused(`${user.email} changed its email since the plan was made`)
}

export type CleanupReport = {
  applied: boolean
  usersDeleted: string[]
  householdsDeleted: string[]
}

/**
 * Carries out a plan. Without `apply`, deletes nothing (dry run). With it, before EVERY delete
 * (each household, then the user) it re-reads and re-checks everything, and stops at the first
 * problem:
 * - the user still exists with the same email of this run;
 * - the eligibility rules (demo households re-read, sole owner, no other default);
 * - the user's complete live snapshot equals the planned one, less what this run deleted:
 *   no membership added or gone, default household unchanged, and every remaining household's
 *   members, roles and default users exactly as planned.
 */
export async function applyCleanup(
  store: CleanupStore,
  plan: CleanupPlan,
  { apply }: { apply: boolean },
): Promise<CleanupReport> {
  const report: CleanupReport = { applied: apply, usersDeleted: [], householdsDeleted: [] }
  if (!apply) return report
  if (!isRunId(plan.runId)) throw new CleanupRefused('not a valid run ID')

  for (const user of plan.users) {
    const deleted = new Set<string>()

    /** Every check, against live state, for the next step. */
    const recheck = async () => {
      await checkUserUnchanged(store, user, plan.runId)
      // The demo user's households are read again: it may have joined one since the plan.
      const demoHouseholds = await demoHouseholdsOf(store, plan.demoUserId)
      for (const h of plan.demoHouseholds) demoHouseholds.add(h)
      const live = await readSnapshot(store, user.id)
      const reason = await userRefusal(store, user.id, live.households, demoHouseholds)
      if (reason) throw new CleanupRefused(`${user.email}: ${reason}`)
      compareSnapshots(user.email, expectedSnapshot(user, deleted), live)
    }

    for (const household of user.households) {
      await recheck() // immediately before this household's delete
      const removed = await store.deleteHousehold(household)
      if (removed !== 1)
        throw new CleanupRefused(
          `deleting a household of ${user.email} removed ${removed} rows, not 1`,
        )
      deleted.add(household)
      report.householdsDeleted.push(household)
    }

    // Immediately before deleting the user: nothing of it may be left to orphan.
    await checkUserUnchanged(store, user, plan.runId)
    const left = await store.householdsOf(user.id)
    if (left.length > 0)
      throw new CleanupRefused(
        `${user.email} is still a member of ${left.length} household(s); the user is kept`,
      )
    if (await store.defaultHouseholdOf(user.id))
      throw new CleanupRefused(`${user.email} still has a default household; the user is kept`)
    await recheck() // expects no households and no default: the full comparison, once more
    await store.deleteUser(user.id)
    report.usersDeleted.push(user.email)
  }
  return report
}

/**
 * Cleans up exactly the given users of one run, for a suite's afterAll: each must be an
 * account of this run that planCleanup accepts, or nothing at all is deleted. Other users of
 * the same run (another suite file's) are never touched.
 */
export async function cleanupRunUsers(
  store: CleanupStore,
  options: { runId: string; demoEmail: string; userIds: readonly string[] },
): Promise<CleanupReport> {
  const { runId, demoEmail, userIds } = options
  if (userIds.length === 0) return { applied: true, usersDeleted: [], householdsDeleted: [] }
  if (new Set(userIds).size !== userIds.length)
    throw new CleanupRefused('the same user was named twice')
  const plan = await planCleanup(store, { runId, demoEmail })
  const users: PlannedUser[] = []
  for (const id of userIds) {
    const planned = plan.users.find((u) => u.id === id)
    if (planned) {
      users.push(planned)
      continue
    }
    const current = await store.getUser(id)
    const refused = plan.refused.find((r) => r.email === current?.email)
    throw new CleanupRefused(
      refused
        ? `${refused.email}: ${refused.reason}`
        : `user ${id} is not an account of run ${runId}`,
    )
  }
  return applyCleanup(store, { ...plan, users }, { apply: true })
}
