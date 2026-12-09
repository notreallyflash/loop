/**
 * Test-run identity. Every run of the database-backed suites (E2E, RLS) gets one run ID, and
 * every account a test signs up carries it in its email, so cleanup can target exactly the
 * records of one run and nothing from any other run.
 *
 *   lt-20261208t153012-1a2b3c4d               run ID: "lt", UTC time, 8 random hex digits
 *   lt-20261208t153012-1a2b3c4d--fatima-3k9q@loop.test
 *
 * The run ID never contains "--", so the first "--" in an email always ends the run ID: one run's
 * ID can never match another's emails, and emails from before run IDs (e2e-…, rls-…) never match.
 */

export const RUN_ENV = 'LOOP_TEST_RUN'
export const TEST_EMAIL_DOMAIN = 'loop.test'

const RUN_ID = /^lt-\d{8}t\d{6}-[0-9a-f]{8}$/
const LABEL = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const isRunId = (value: unknown): value is string =>
  typeof value === 'string' && RUN_ID.test(value)

/** A new run ID. `now` and `random` are for tests. */
export function createRunId(
  now: Date = new Date(),
  random: Uint8Array = crypto.getRandomValues(new Uint8Array(4)),
): string {
  const stamp = now
    .toISOString()
    .replace(/\.\d{3}Z$/, '')
    .replace(/[-:]/g, '')
    .toLowerCase()
  const hex = [...random.slice(0, 4)].map((b) => b.toString(16).padStart(2, '0')).join('')
  const id = `lt-${stamp}-${hex}`
  if (!isRunId(id)) throw new Error(`could not make a run ID from ${now.toISOString()}`)
  return id
}

/** Records which process started the run, so a re-read config in that process keeps its ID. */
export const RUN_OWNER_ENV = 'LOOP_TEST_RUN_OWNER'

/**
 * Starts a suite run: sets a NEW run ID in `env` (process.env), which worker processes inherit.
 * Called once per suite execution, from Playwright's global setup and the RLS Vitest config.
 *
 * - Never reuses an ID from outside: if LOOP_TEST_RUN is already set by the shell or a parent
 *   process (say, left exported from an earlier run), it refuses, so two separate runs can never
 *   share an ID and cleanup of one can never reach the other.
 * - The same process may call it again (Vitest re-reading its config, Playwright UI re-runs): the
 *   owner marker matches, and the ID it set is kept.
 * - Nothing falls back to an older email convention: a missing or bad ID makes currentRunId()
 *   and testEmail() throw.
 */
export function beginRun(
  env: Record<string, string | undefined> = process.env,
  owner: string = String(process.pid),
  create: () => string = createRunId,
): string {
  const existing = env[RUN_ENV]
  if (existing !== undefined) {
    if (env[RUN_OWNER_ENV] === owner && isRunId(existing)) return existing
    throw new Error(
      `${RUN_ENV} is already set (${JSON.stringify(existing)}) by something other than this run. ` +
        `Each run makes its own ID: unset ${RUN_ENV} and start the suite again.`,
    )
  }
  const id = create()
  if (!isRunId(id)) throw new Error('could not make a valid run ID')
  env[RUN_ENV] = id
  env[RUN_OWNER_ENV] = owner
  return id
}

/** The current run's ID, set by the suite's global setup. Throws if missing or malformed. */
export function currentRunId(env: Record<string, string | undefined> = process.env): string {
  const id = env[RUN_ENV]
  if (!isRunId(id)) throw new Error(`${RUN_ENV} is not set to a valid run ID`)
  return id
}

let emailCount = 0

/** A sign-up email belonging to this run. The label says which test made it. */
export function testEmail(
  runId: string,
  label: string,
  unique: string = `${++emailCount}${Math.random().toString(36).slice(2, 6)}`,
): string {
  if (!isRunId(runId)) throw new Error('not a run ID')
  const clean = `${label}-${unique}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  if (!LABEL.test(clean)) throw new Error(`unusable label: ${label}`)
  return `${runId}--${clean}@${TEST_EMAIL_DOMAIN}`
}

/** True only for an email made by testEmail() for exactly this run. */
export function emailBelongsToRun(email: string | null | undefined, runId: string): boolean {
  if (!email || !isRunId(runId)) return false
  const lower = email.toLowerCase()
  const at = lower.lastIndexOf('@')
  if (at === -1 || lower.slice(at + 1) !== TEST_EMAIL_DOMAIN) return false
  const local = lower.slice(0, at)
  const split = local.indexOf('--')
  if (split === -1) return false
  return local.slice(0, split) === runId && LABEL.test(local.slice(split + 2))
}
