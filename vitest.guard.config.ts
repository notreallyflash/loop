import { defineConfig } from 'vitest/config'

// Offline tests of the database target guard (tests/db/target.ts). They never connect to a
// database: no globalSetup (that is what connects in vitest.db.config.ts), and unlike that config
// it does not load VERIFY_LOOP_* from .env files, so they need no credentials and run in CI.
// `npm run test:db` runs them again as part of the live suite.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/db/target.test.ts'],
  },
})
