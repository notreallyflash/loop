/**
 * Offline checks that every suite that signs up accounts takes the run ID from one place.
 * Reads source files only: nothing here starts Playwright, Vitest's RLS config or a database.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import globalSetup from '../e2e/global-setup.ts'
import { currentRunId, isRunId, RUN_ENV, RUN_OWNER_ENV } from '../support/test-run.ts'

const read = (path: string) => readFileSync(path, 'utf8')
const suiteFiles = ['tests/e2e', 'tests/integration'].flatMap((dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(dir, f).replaceAll('\\', '/')),
)

describe('Playwright: the run ID comes from the global setup', () => {
  const saved = { id: process.env[RUN_ENV], owner: process.env[RUN_OWNER_ENV] }
  afterEach(() => {
    for (const [key, value] of [
      [RUN_ENV, saved.id],
      [RUN_OWNER_ENV, saved.owner],
    ] as const)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
  })

  it('is wired as globalSetup in playwright.config.ts', () => {
    expect(read('playwright.config.ts')).toMatch(
      /globalSetup:\s*'\.\/tests\/e2e\/global-setup\.ts'/,
    )
  })

  it('sets one ID in process.env, which the workers inherit, and keeps it on a re-run', () => {
    delete process.env[RUN_ENV]
    delete process.env[RUN_OWNER_ENV]
    globalSetup()
    const id = currentRunId()
    expect(isRunId(id)).toBe(true)
    globalSetup()
    expect(currentRunId()).toBe(id)
    expect(currentRunId({ ...process.env })).toBe(id) // a worker's inherited environment
  })

  it('refuses an ID inherited from outside the run', () => {
    process.env[RUN_ENV] = 'lt-20261207t090000-99999999'
    process.env[RUN_OWNER_ENV] = 'another-process'
    expect(() => globalSetup()).toThrow(RUN_ENV)
  })
})

describe('RLS: the run ID comes from vitest.integration.config.ts', () => {
  const config = read('vitest.integration.config.ts')

  it('starts a new run with beginRun, not an inherited or fallback ID', () => {
    expect(config).toMatch(/const runId = beginRun\(\)/)
    expect(config).not.toMatch(/\?\?=|createRunId/)
  })

  it('passes it to the workers after the .env values, so no .env file can replace it', () => {
    expect(config).toMatch(
      /env:\s*\{\s*\.\.\.loadEnv\('development', process\.cwd\(\), ''\),\s*\[RUN_ENV\]:\s*runId\s*\}/,
    )
  })
})

describe('every sign-up in the suites carries the run ID', () => {
  it.each(suiteFiles)('%s', (file) => {
    const source = read(file)
    const signsUp = /auth\.signUp\(|goto\('\/signup'\)/.test(source)
    if (signsUp) expect(source).toMatch(/testEmail\(currentRunId\(\),/)
    // No hand-made test addresses: the demo account comes from scripts/demo-data.ts, and test
    // accounts from testEmail(), so nothing can fall back to the old e2e-…/rls-… convention.
    expect(source).not.toMatch(/@loop\.test/)
    expect(source).not.toMatch(/Date\.now\(\)/)
  })

  it('found the suites', () => {
    expect(suiteFiles).toEqual(
      expect.arrayContaining([
        'tests/e2e/helpers.ts',
        'tests/e2e/foundation.spec.ts',
        'tests/integration/rls.test.ts',
        'tests/integration/shopping-list-rls.test.ts',
      ]),
    )
  })

  it('RLS suites clean up household-first through cleanupRunUsers, never deleteUser directly', () => {
    for (const file of suiteFiles.filter((f) => f.startsWith('tests/integration/'))) {
      const source = read(file)
      expect(source, file).toMatch(/cleanupRunUsers\(createSupabaseCleanupStore\(process\.env\)/)
      expect(source, file).not.toMatch(
        /deleteUser\(|auth\.admin|SUPABASE_SECRET_KEY|createClient\(url, secret/,
      )
    }
  })
})
