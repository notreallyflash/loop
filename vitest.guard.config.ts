import { defineConfig } from 'vitest/config'

// Offline guard tests, run in CI:
// - tests/db/target.test.ts: the database target guard (tests/db/target.ts). `npm run test:db`
//   runs these again as part of the live verification suite.
// - tests/cleanup/**: run-scoped test cleanup (its refusals, against an in-memory store), run-ID
//   creation and propagation (source checks of the suites and their configs).
// - tests/seed/**: the demo seed's target, account, household, fixture, dry-run, plan-binding
//   and replacement rules (scripts/seed-core.ts), against an in-memory store, and its Supabase
//   adapter (scripts/seed-store.ts) against a mock client.
// None connects to a database or creates a Supabase client: no globalSetup (that is what connects
// in vitest.db.config.ts), and no .env files are loaded, so they need no credentials.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/db/target.test.ts', 'tests/cleanup/**/*.test.ts', 'tests/seed/**/*.test.ts'],
  },
})
