import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

// Integration tests hit the local Supabase stack; kept out of `npm test`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    env: loadEnv('development', process.cwd(), ''),
    testTimeout: 20_000,
    fileParallelism: false,
  },
})
