/**
 * Creates (or refreshes) the LOCAL LOOP demo account and its household inventory.
 *
 *   npm run seed:demo                              dry run: checks, prints the plan, writes nothing
 *   npm run seed:demo -- --apply                   full reseed (items, shopping list, account)
 *   npm run seed:demo -- --shopping-only           dry run of the shopping-list-only mode
 *   npm run seed:demo -- --shopping-only --apply   replaces ONLY the demo shopping list
 *
 * Every run prints a plan fingerprint. Adding --expect-plan=<fingerprint> (from the dry run you
 * reviewed) to an --apply refuses, writing nothing, unless the plan is still exactly that one.
 * Without it, --apply still refuses if the rows change between its own plan and its writes.
 *
 * --shopping-only changes nothing but the demo household's shopping_list_items: it is handed a
 * store without any item or account method (shoppingOnlyStore), and never creates the account.
 *
 * Re-run before every demo: the household's items and shopping list are replaced with data
 * whose dates are relative to today, so statuses always look right. The account is created
 * once through the Auth admin API, so it is a real, sign-in-able user.
 *
 * Reads VITE_SUPABASE_URL, SUPABASE_SECRET_KEY, DEMO_EMAIL and DEMO_PASSWORD from .env.local
 * only, and refuses anything but the local LOOP API (http://127.0.0.1:55321). Every rule, and
 * how a failed run can leave duplicates but never an empty demo: scripts/seed-core.ts.
 * Never ship the secret key to the browser; it is never printed.
 */
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import {
  parseSeedArgs,
  resolveSeedTarget,
  SeedRefused,
  seedDemo,
  seedShoppingList,
  shoppingOnlyStore,
} from './seed-core.ts'
import { supabaseSeedStore } from './seed-store.ts'

function readEnvFile(): Record<string, string> | null {
  try {
    return parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8')) as Record<
      string,
      string
    >
  } catch {
    return null
  }
}

async function main() {
  // Arguments and target are checked before any client exists or any request is made.
  const { apply, shoppingOnly, expectPlan } = parseSeedArgs(process.argv.slice(2))
  const target = resolveSeedTarget(readEnvFile(), process.env)
  const admin = createClient(target.url, target.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const log = (line: string) => console.log(line)
  const store = supabaseSeedStore(admin)
  if (shoppingOnly)
    await seedShoppingList(shoppingOnlyStore(store), { target, apply, expectPlan, log })
  else await seedDemo(store, { target, apply, expectPlan, log })
}

main().catch((err) => {
  console.error(err instanceof SeedRefused ? err.message : err)
  process.exit(1)
})
