/**
 * Removes the accounts and households created by ONE test run, against the local LOOP API only.
 *
 *   npm run test:cleanup -- --run lt-20261208t153012-1a2b3c4d           dry run: lists, deletes nothing
 *   npm run test:cleanup -- --run lt-20261208t153012-1a2b3c4d --apply   deletes
 *
 * The run ID is printed by the E2E and RLS suites when they start. There is deliberately no
 * option to clean "all" runs or the latest one, and no suite runs this for an earlier run.
 * Rules and deletion order: tests/cleanup/cleanup.ts.
 * Needs VITE_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local; the key is never printed.
 */
import { demoCredentials } from './demo-data.ts'
import {
  applyCleanup,
  CleanupRefused,
  parseCleanupArgs,
  planCleanup,
} from '../tests/cleanup/cleanup.ts'
import { createSupabaseCleanupStore } from '../tests/cleanup/supabase-store.ts'

async function main() {
  // Both checks (arguments, then target) run before any client exists or any request is made.
  const { runId, apply } = parseCleanupArgs(process.argv.slice(2))
  const store = createSupabaseCleanupStore(process.env)

  const plan = await planCleanup(store, { runId, demoEmail: demoCredentials(process.env).email })
  console.log(`Run ${runId}: ${plan.users.length} test account(s) to remove`)
  for (const user of plan.users)
    console.log(`  ${user.email} (${user.households.length} household(s))`)
  for (const { email, reason } of plan.refused) console.log(`  KEPT ${email}: ${reason}`)

  const report = await applyCleanup(store, plan, { apply })
  console.log(
    apply
      ? `Removed ${report.usersDeleted.length} account(s) and ${report.householdsDeleted.length} household(s).`
      : 'Dry run: nothing was deleted. Add --apply to delete the accounts listed above.',
  )
}

main().catch((err) => {
  console.error(err instanceof CleanupRefused ? err.message : err)
  process.exit(1)
})
