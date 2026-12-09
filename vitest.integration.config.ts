import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { beginRun, RUN_ENV } from './tests/support/test-run.ts'

// One new ID for this run: every account the tests sign up carries it (tests/support/test-run.ts).
// It is passed to the test workers explicitly below, after the .env values, so a LOOP_TEST_RUN
// in an .env file can never replace it; one already set in the shell is refused by beginRun.
const runId = beginRun()
console.log(`LOOP test run ${runId} (cleanup: npm run test:cleanup -- --run ${runId})`)

// Integration tests hit the local Supabase stack; kept out of `npm test`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    env: { ...loadEnv('development', process.cwd(), ''), [RUN_ENV]: runId },
    testTimeout: 20_000,
    fileParallelism: false,
  },
})
