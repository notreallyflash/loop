import { beginRun } from '../support/test-run.ts'

/**
 * Runs once per `playwright test`, in the runner process, before any worker starts. Workers are
 * child processes and inherit process.env, so every worker of this run sees the same ID.
 * beginRun refuses an ID inherited from outside, so separate runs never share one.
 * Cleanup is never run from here; see scripts/test-cleanup.ts.
 */
export default function globalSetup() {
  const runId = beginRun()
  console.log(`LOOP test run ${runId} (cleanup: npm run test:cleanup -- --run ${runId})`)
}
