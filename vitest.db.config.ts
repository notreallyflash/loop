import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// Database tests for the inventory-ledger design. They run ONLY against the isolated
// verify_loop stack (port 55326); tests/db/target.ts refuses every other target.
// Only VERIFY_LOOP_* variables are loaded from .env files.
Object.assign(process.env, {
  ...loadEnv('development', process.cwd(), 'VERIFY_LOOP_'),
  ...process.env,
})

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/db/**/*.test.ts'],
    globalSetup: ['tests/db/global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})
