import { describe, expect, it } from 'vitest'
import {
  beginRun,
  createRunId,
  currentRunId,
  emailBelongsToRun,
  isRunId,
  RUN_ENV,
  RUN_OWNER_ENV,
  testEmail,
} from '../support/test-run.ts'

const RUN = 'lt-20261208t153012-1a2b3c4d'
const OTHER_SAME_SECOND = 'lt-20261208t153012-1a2b3c4e'

describe('run IDs', () => {
  it('are made from the UTC time and 8 random hex digits', () => {
    expect(
      createRunId(new Date('2026-12-08T15:30:12.345Z'), Uint8Array.of(0x1a, 0x2b, 0x3c, 0x4d)),
    ).toBe(RUN)
  })

  it('differ between runs started in the same second', () => {
    const ids = new Set(
      Array.from({ length: 200 }, () => createRunId(new Date('2026-12-08T15:30:12Z'))),
    )
    expect(ids.size).toBe(200)
    for (const id of ids) expect(isRunId(id)).toBe(true)
  })

  it.each([
    '',
    'lt-20261208t153012-1a2b3c4',
    'lt-20261208t153012-1a2b3c4d5',
    'LT-20261208T153012-1A2B3C4D',
    'lt-20261208t153012-1a2b3c4g',
    'lt-20261208-1a2b3c4d',
    'lt-20261208t153012--1a2b3c4d',
    ' lt-20261208t153012-1a2b3c4d',
    'e2e-1765207812000-abcde',
    'lt-*',
  ])('rejects %j', (value) => {
    expect(isRunId(value)).toBe(false)
  })

  it('reads the current run from the environment, and refuses a missing or bad one', () => {
    expect(currentRunId({ [RUN_ENV]: RUN })).toBe(RUN)
    expect(() => currentRunId({})).toThrow(RUN_ENV)
    expect(() => currentRunId({ [RUN_ENV]: 'lt-*' })).toThrow(RUN_ENV)
  })
})

describe('test emails', () => {
  it('carry the run ID, then "--", then a label', () => {
    expect(testEmail(RUN, 'Fatima', '1ab2')).toBe(`${RUN}--fatima-1ab2@loop.test`)
    expect(testEmail(RUN, 'RLS shopping!', 'x')).toBe(`${RUN}--rls-shopping-x@loop.test`)
  })

  it('are unique within a run', () => {
    const emails = new Set(Array.from({ length: 100 }, () => testEmail(RUN, 'Fatima')))
    expect(emails.size).toBe(100)
    for (const email of emails) expect(emailBelongsToRun(email, RUN)).toBe(true)
  })

  it('refuse a malformed run ID or an empty label', () => {
    expect(() => testEmail('e2e-123', 'x')).toThrow()
    expect(() => testEmail(RUN, '!!!', '')).toThrow()
  })
})

describe('emailBelongsToRun: exact run only', () => {
  it('matches the run’s own emails, in any letter case', () => {
    expect(emailBelongsToRun(`${RUN}--fatima-1ab2@loop.test`, RUN)).toBe(true)
    expect(emailBelongsToRun(`${RUN}--fatima-1ab2@loop.test`.toUpperCase(), RUN)).toBe(true)
  })

  it.each([
    ['another run in the same second', `${OTHER_SAME_SECOND}--fatima-1@loop.test`],
    ['a run whose ID extends this one', `${RUN}5--fatima-1@loop.test`],
    ['a run whose ID ends inside this one', `${RUN.slice(0, -1)}--fatima-1@loop.test`],
    ['text before the run ID', `x${RUN}--fatima-1@loop.test`],
    ['no label', `${RUN}--@loop.test`],
    ['a label with "--"', `${RUN}--a--b@loop.test`],
    ['the run ID without the "--"', `${RUN}@loop.test`],
    ['another domain', `${RUN}--fatima-1@loop.test.example.com`],
    ['a look-alike domain', `${RUN}--fatima-1@evil-loop.test`],
    ['a pre-run-ID E2E email', 'e2e-1765207812000-abcde@loop.test'],
    ['a pre-run-ID RLS email', 'rls-shopping-1765207812000@loop.test'],
    ['the demo account', 'demo@loop.test'],
    ['no email', null],
  ])('does not match %s', (_label, email) => {
    expect(emailBelongsToRun(email, RUN)).toBe(false)
  })

  it('matches nothing when the run ID itself is not valid', () => {
    expect(emailBelongsToRun('lt---fatima-1@loop.test', 'lt-')).toBe(false)
    expect(emailBelongsToRun(`${RUN}--a@loop.test`, '')).toBe(false)
  })
})

describe('beginRun: one new ID per suite execution', () => {
  it('sets a new run ID and marks this process as its owner', () => {
    const env: Record<string, string | undefined> = {}
    const id = beginRun(env, '100')
    expect(isRunId(id)).toBe(true)
    expect(env).toEqual({ [RUN_ENV]: id, [RUN_OWNER_ENV]: '100' })
  })

  it('keeps its own ID when the same process starts again (config re-read, UI re-run)', () => {
    const env: Record<string, string | undefined> = {}
    const id = beginRun(env, '100')
    expect(beginRun(env, '100')).toBe(id)
  })

  it('gives workers the same ID: they inherit the environment it was set in', () => {
    const env: Record<string, string | undefined> = {}
    const id = beginRun(env, '100')
    const workerEnv = { ...env } // what a child process inherits
    expect(currentRunId(workerEnv)).toBe(id)
    expect(emailBelongsToRun(testEmail(currentRunId(workerEnv), 'worker'), id)).toBe(true)
  })

  it('gives separate suite executions different IDs', () => {
    const ids = Array.from({ length: 50 }, (_, i) => beginRun({}, String(i)))
    expect(new Set(ids).size).toBe(50)
  })

  it.each([
    ['left over from an earlier run in the shell', { [RUN_ENV]: RUN }],
    ['owned by another process', { [RUN_ENV]: RUN, [RUN_OWNER_ENV]: '99' }],
    [
      'malformed, even from this process',
      { [RUN_ENV]: 'e2e-1765207812000', [RUN_OWNER_ENV]: '100' },
    ],
    ['empty', { [RUN_ENV]: '' }],
  ])(
    'refuses an ID %s instead of reusing it',
    (_label, env: Record<string, string | undefined>) => {
      const before = { ...env }
      expect(() => beginRun(env, '100')).toThrow(`unset ${RUN_ENV}`)
      expect(env).toEqual(before)
    },
  )

  it('refuses rather than set an invalid ID', () => {
    const env: Record<string, string | undefined> = {}
    expect(() => beginRun(env, '100', () => 'e2e-123')).toThrow('valid run ID')
    expect(env).toEqual({})
  })

  it('leaves no fallback: without a run ID, sign-up emails cannot be made', () => {
    expect(() => testEmail(currentRunId({}), 'fatima')).toThrow(RUN_ENV)
  })
})
