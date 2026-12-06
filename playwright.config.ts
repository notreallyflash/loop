import { defineConfig, devices } from '@playwright/test'

// E2E runs against the dev server + local Supabase (npm run db:start, seed:demo).
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  // All tests share one local Supabase in Docker. In parallel it slows sharply
  // (REST 0.4s -> 5-6s, measured 2026-12-06), so run serially for stable results.
  workers: 1,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5175',
    trace: 'retain-on-failure',
  },
  projects: [
    // Figma frame size (iPhone 16: 393 x 852)
    {
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 393, height: 852 }, hasTouch: true },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:5175',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
