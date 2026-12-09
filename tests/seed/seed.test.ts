/**
 * Offline tests of the demo seed's safety rules (scripts/seed-core.ts) against an in-memory
 * store. Nothing here creates a Supabase client or reads .env.local.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  CATEGORIES,
  demoHousehold,
  fakeStore,
  seeded,
  SECRET,
  TARGET,
  TODAY,
  type FakeSeed,
} from './fake-store.ts'
import {
  buildSeedRows,
  checkDemoEmail,
  DEMO_FIXTURES,
  parseSeedArgs,
  resolveSeedTarget,
  SeedDeleteFailed,
  SeedRefused,
  seedDemo,
  verifyDemoHousehold,
  type Fixtures,
} from '../../scripts/seed-core.ts'

const FILE = {
  VITE_SUPABASE_URL: 'http://127.0.0.1:55321',
  SUPABASE_SECRET_KEY: SECRET,
  DEMO_EMAIL: 'demo@loop.test',
  DEMO_PASSWORD: 'loop-demo-2026',
}
const run = (f: FakeSeed, apply: boolean, fixtures?: Fixtures) =>
  seedDemo(f.store, { target: TARGET, apply, today: TODAY, fixtures })

/** Resolve with .env.local = file and the process environment = file + overrides. */
const resolve = (
  file: Record<string, string> | null,
  overrides: Record<string, string | undefined> = {},
) => resolveSeedTarget(file, { ...(file ?? {}), ...overrides })

describe('resolveSeedTarget: the local LOOP API only, from .env.local only', () => {
  it('accepts the local API at exactly http://127.0.0.1:55321', () => {
    expect(resolve(FILE)).toEqual({
      url: 'http://127.0.0.1:55321',
      secretKey: SECRET,
      email: 'demo@loop.test',
      password: 'loop-demo-2026',
    })
    expect(resolve({ ...FILE, VITE_SUPABASE_URL: 'http://127.0.0.1:55321/' }).url).toBe(
      'http://127.0.0.1:55321',
    )
  })

  it.each([
    ['a hosted project', 'https://abcdefgh.supabase.co', 'local http'],
    ['a hosted project over http on 55321', 'http://abcdefgh.supabase.co:55321', 'loopback'],
    ['the LOOP database port', 'http://127.0.0.1:55322', 'LOOP database'],
    ['Studio', 'http://127.0.0.1:55323', 'Studio'],
    ['the verification project', 'http://127.0.0.1:55326', 'verification database'],
    ['another local Supabase', 'http://127.0.0.1:54321', 'port must be 55321'],
    ['localhost instead of 127.0.0.1', 'http://localhost:55321', 'exactly http://127.0.0.1:55321'],
    ['IPv6 loopback', 'http://[::1]:55321', 'exactly http://127.0.0.1:55321'],
    ['a LAN address', 'http://192.168.1.20:55321', 'loopback'],
    ['a path', 'http://127.0.0.1:55321/rest/v1', 'path'],
    ['a query', 'http://127.0.0.1:55321/?x=1', '"?"'],
    ['credentials', 'http://u:p@127.0.0.1:55321', '"@"'],
    ['a database URL', 'postgresql://postgres:postgres@127.0.0.1:55322/postgres', '"@"'],
    ['no URL', '', 'not set'],
  ])('refuses %s', (_label, url, reason) => {
    expect(() => resolve({ ...FILE, VITE_SUPABASE_URL: url })).toThrow(reason)
  })

  it.each([
    ['a publishable key', 'sb_publishable_abc', 'publishable key'],
    ['a key that is not sb_secret_ (e.g. a JWT)', 'eyJhbGciOi.service.role', 'sb_secret_'],
    ['no key', '', 'not set'],
  ])('refuses %s, without printing it', (_label, key, reason) => {
    let message = ''
    try {
      resolve({ ...FILE, SUPABASE_SECRET_KEY: key })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain(reason)
    if (key) expect(message).not.toContain(key)
  })

  it.each([
    ['the URL', 'VITE_SUPABASE_URL', 'https://abcdefgh.supabase.co'],
    ['the key', 'SUPABASE_SECRET_KEY', 'sb_secret_hosted-key'],
    ['the demo email', 'DEMO_EMAIL', 'someone@example.com'],
    ['the demo password', 'DEMO_PASSWORD', 'other-password'],
  ])('refuses a shell variable overriding %s in .env.local', (_label, key, value) => {
    let message = ''
    try {
      resolve(FILE, { [key]: value })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain(`${key} in the environment differs from .env.local`)
    expect(message).not.toContain(value)
  })

  it('refuses a seed variable set only in the shell', () => {
    const { DEMO_EMAIL: _, ...file } = FILE
    expect(() => resolve(file, { DEMO_EMAIL: 'demo@loop.test' })).toThrow(
      'DEMO_EMAIL is set in the environment but not in .env.local',
    )
  })

  it('refuses when .env.local was not loaded (run without npm run seed:demo)', () => {
    expect(() => resolveSeedTarget(FILE, {})).toThrow('is not loaded')
  })

  it('refuses when .env.local cannot be read', () => {
    expect(() => resolveSeedTarget(null, FILE)).toThrow('.env.local could not be read')
  })

  it('uses the defaults when the demo variables are absent everywhere', () => {
    const { DEMO_EMAIL: _e, DEMO_PASSWORD: _p, ...file } = FILE
    expect(resolve(file)).toMatchObject({ email: 'demo@loop.test', password: 'loop-demo-2026' })
  })

  it('refuses a demo password shorter than 8 characters', () => {
    expect(() => resolve({ ...FILE, DEMO_PASSWORD: 'short' })).toThrow('shorter than 8')
  })
})

describe('checkDemoEmail', () => {
  it.each(['demo@loop.test', 'Demo@LOOP.test', 'noor.demo@loop.test'])('accepts %s', (email) => {
    expect(() => checkDemoEmail(email)).not.toThrow()
  })

  it.each([
    ['another domain', 'demo@example.com', '@loop.test'],
    ['a look-alike domain', 'demo@loop.test.example.com', '@loop.test'],
    [
      'a run-ID test email',
      'lt-20261209t070715-1751c807--rls-other-1ab2@loop.test',
      'test account',
    ],
    ['a run-ID prefix alone', 'lt-20261209t070715-1751c807@loop.test', 'test account'],
    ['a legacy E2E email', 'e2e-1765207812000-mobile@loop.test', 'test account'],
    ['a legacy RLS email', 'rls-shopping-1765207812000@loop.test', 'test account'],
    ['a "--" label', 'demo--x@loop.test', 'test account'],
    ['an empty email', '', '@loop.test'],
  ])('refuses %s', (_label, email, reason) => {
    expect(() => checkDemoEmail(email)).toThrow(reason)
  })
})

describe('parseSeedArgs: dry run by default', () => {
  it('is a dry run unless --apply is given', () => {
    const none = { expectPlan: null }
    expect(parseSeedArgs([])).toEqual({ apply: false, shoppingOnly: false, ...none })
    expect(parseSeedArgs(['--dry-run'])).toEqual({ apply: false, shoppingOnly: false, ...none })
    expect(parseSeedArgs(['--apply'])).toEqual({ apply: true, shoppingOnly: false, ...none })
    expect(parseSeedArgs(['--shopping-only'])).toEqual({
      apply: false,
      shoppingOnly: true,
      ...none,
    })
    expect(parseSeedArgs(['--shopping-only', '--apply'])).toEqual({
      apply: true,
      shoppingOnly: true,
      ...none,
    })
  })

  it('accepts --expect-plan=<16 hex digits> with --apply, in either mode', () => {
    expect(parseSeedArgs(['--apply', '--expect-plan=0123456789abcdef'])).toEqual({
      apply: true,
      shoppingOnly: false,
      expectPlan: '0123456789abcdef',
    })
    expect(parseSeedArgs(['--expect-plan=fedcba9876543210', '--shopping-only', '--apply'])).toEqual(
      { apply: true, shoppingOnly: true, expectPlan: 'fedcba9876543210' },
    )
  })

  it.each([
    [['--apply', '--dry-run']],
    [['--apply', '--apply']],
    [['--shopping-only', '--shopping-only']],
    [['--shopping-only', '--apply', '--dry-run']],
    [['--shopping']],
    [['--items-only']],
    [['--yes']],
    [['apply']],
    [['--expect-plan=0123456789abcdef']],
    [['--dry-run', '--expect-plan=0123456789abcdef']],
    [['--apply', '--expect-plan']],
    [['--apply', '--expect-plan=']],
    [['--apply', '--expect-plan=0123456789ABCDEF']],
    [['--apply', '--expect-plan=0123456789abcde']],
    [['--apply', '--expect-plan=0123456789abcdef0']],
    [['--apply', '--expect-plan=0123456789abcdef', '--expect-plan=0123456789abcdef']],
  ])('refuses %j', (argv) => {
    expect(() => parseSeedArgs(argv)).toThrow(SeedRefused)
  })
})

describe('buildSeedRows: every fixture validated before any write', () => {
  const ids = { householdId: 'h-demo', userId: 'demo' }

  it('builds the 53 demo items and 5 shopping entries with resolved categories', () => {
    const rows = buildSeedRows(DEMO_FIXTURES, CATEGORIES, ids, TODAY)
    expect(rows.items).toHaveLength(53)
    expect(rows.shopping.map((r) => r.name)).toEqual([
      'Lettuce',
      'Chicken thighs',
      'Oats',
      'Greek yogurt',
      'Lemons',
    ])
    expect(rows.items.every((r) => r.category_id.startsWith('c-'))).toBe(true)
    expect(rows.items.find((r) => r.name === 'Spinach')!.date).toBe('2026-12-09')
  })

  const broken = (change: (f: { active: any[]; history: any[]; shopping: any[] }) => void) => {
    const f = {
      active: DEMO_FIXTURES.active.map((r) => [...r]),
      history: DEMO_FIXTURES.history.map((r) => [...r]),
      shopping: DEMO_FIXTURES.shopping.map((r) => [...r]),
    }
    change(f)
    return f as unknown as Fixtures
  }

  it.each([
    ['an unknown category', (f: any) => (f.active[0][1] = 'caviar'), 'unknown category caviar'],
    ['a missing active record', (f: any) => f.active.pop(), '17 active records, expected 18'],
    [
      'an extra shopping entry',
      (f: any) => f.shopping.push(['Salt', 'other', false]),
      '6 shopping',
    ],
    ['a zero quantity', (f: any) => (f.active[0][2] = 0), 'quantity'],
    ['a 3-dp quantity', (f: any) => (f.active[0][2] = 1.125), 'quantity'],
    ['a date type without a date', (f: any) => (f.active[0][6] = null), 'must pair'],
    ['a 4-dp price', (f: any) => (f.active[0][7] = 0.4567), 'price'],
    ['a negative price', (f: any) => (f.history[0][3] = -1), 'price'],
    ['an unknown storage', (f: any) => (f.active[0][4] = 'cellar'), 'unknown storage'],
    ['a blank item name', (f: any) => (f.active[0][0] = '  '), 'name must be'],
    ['an over-long unit', (f: any) => (f.active[0][3] = 'x'.repeat(21)), 'unit'],
    ['an unknown outcome', (f: any) => (f.history[0][4] = 'lost'), 'unknown status'],
    ['a blank shopping name', (f: any) => (f.shopping[0][0] = ''), 'shopping 1: name'],
  ])('refuses %s', (_label, change, reason) => {
    expect(() => buildSeedRows(broken(change), CATEGORIES, ids, TODAY)).toThrow(reason)
  })

  it('lists every problem at once', () => {
    const f = broken((x) => {
      x.active[0][1] = 'caviar'
      x.shopping[0][0] = ''
    })
    expect(() => buildSeedRows(f, CATEGORIES, ids, TODAY)).toThrow(
      /unknown category caviar[\s\S]*shopping 1: name/,
    )
  })

  it('refuses duplicate category slugs', () => {
    expect(() =>
      buildSeedRows(DEMO_FIXTURES, [...CATEGORIES, { id: 'c-x', slug: 'dairy' }], ids, TODAY),
    ).toThrow('category dairy is not unique')
  })
})

// ---------------------------------------------------------------------------------------------

describe('verifyDemoHousehold: the demo user must be its household’s sole owner', () => {
  it('accepts the demo user as sole owner', async () => {
    const f = seeded()
    expect(await verifyDemoHousehold(f.store, 'demo')).toEqual({
      id: 'h-demo',
      name: "Noor's home",
    })
  })

  it.each([
    ['no default household', (f: any) => f.defaults.set('demo', null), 'no default household'],
    [
      'a default household that does not exist',
      (f: any) => f.households.delete('h-demo'),
      'does not exist',
    ],
    ['another member', (f: any) => f.members.get('h-demo').set('u-other', 'member'), '2 member(s)'],
    [
      'the demo user only as a plain member',
      (f: any) => f.members.get('h-demo').set('demo', 'member'),
      'does not own',
    ],
    [
      'a household the demo user is not in',
      (f: any) => f.defaults.set('demo', 'h-u-other'),
      '1 member(s)',
    ],
  ])('refuses %s', async (_label, change, reason) => {
    const f = seeded()
    change(f)
    await expect(verifyDemoHousehold(f.store, 'demo')).rejects.toThrow(reason)
  })
})

describe('seedDemo: dry run (the default) only reads', () => {
  it('reports target, account, household, existing rows and the plan, and writes nothing', async () => {
    const f = seeded()
    const lines: string[] = []
    const report = await seedDemo(f.store, {
      target: TARGET,
      apply: false,
      today: TODAY,
      log: (l) => lines.push(l),
    })
    expect(f.writes).toEqual([])
    expect(report).toMatchObject({
      applied: false,
      target: 'http://127.0.0.1:55321',
      email: 'demo@loop.test',
      userId: 'demo',
      household: { id: 'h-demo', name: "Noor's home" },
      existing: { active: 1, history: 2, shopping: 5 },
      insert: { items: 53, shopping: 5 },
    })
    expect(lines.join('\n')).toMatch(
      /Target:.*127\.0\.0\.1:55321[\s\S]*Dry run: nothing was written/,
    )
    expect(lines.join('\n')).not.toContain(SECRET)
  })

  it('does not create a missing demo user', async () => {
    const f = fakeStore()
    const report = await run(f, false)
    expect(report.userId).toBeNull()
    expect(f.writes).toEqual([])
    expect(f.users.size).toBe(0)
  })

  it('still refuses invalid fixtures and an unsafe household', async () => {
    const f = seeded()
    const bad = { ...DEMO_FIXTURES, shopping: DEMO_FIXTURES.shopping.slice(1) }
    await expect(run(f, false, bad)).rejects.toThrow('4 shopping records')
    f.members.get('h-demo')!.set('u-other', 'member')
    await expect(run(f, false)).rejects.toThrow('2 member(s)')
    expect(f.writes).toEqual([])
  })
})

describe('seedDemo --apply', () => {
  it('inserts and verifies first, then deletes exactly the old rows, account last', async () => {
    const f = seeded()
    const report = await run(f, true)
    expect(f.writes).toEqual([
      'insertItems 53',
      'insertShopping 5',
      'deleteItems 3',
      'deleteShopping 5',
      'setPassword demo',
    ])
    expect(report).toMatchObject({
      applied: true,
      inserted: { items: 53, shopping: 5 },
      deleted: { items: 3, shopping: 5 },
    })
    const d = demoHousehold(f)
    expect(d.items).toHaveLength(53)
    expect(d.shopping.map((r) => r.name)).toEqual([
      'Lettuce',
      'Chicken thighs',
      'Oats',
      'Greek yogurt',
      'Lemons',
    ])
    expect(d.items.some((r) => r.id.startsWith('old-'))).toBe(false)
    // Another household is never touched.
    expect(f.items.find((r) => r.id === 'other-item')).toBeTruthy()
    expect(f.shopping.find((r) => r.id === 'other-entry')).toBeTruthy()
  })

  it('is repeatable: a second run replaces the first run’s rows, same content', async () => {
    const f = seeded()
    await run(f, true)
    await run(f, true)
    expect(demoHousehold(f).items).toHaveLength(53)
    expect(demoHousehold(f).shopping).toHaveLength(5)
  })

  it('creates a missing demo user (sign-up makes its household), then seeds it', async () => {
    const f = fakeStore()
    const report = await run(f, true)
    expect(f.writes.slice(0, 3)).toEqual([
      'createUser demo@loop.test',
      'insertItems 53',
      'insertShopping 5',
    ])
    expect(f.writes).not.toContain(`setPassword ${report.userId}`)
    expect(report.household?.name).toBe("Noor's home")
  })

  it('refuses an unsafe household before any write, the account included', async () => {
    const f = seeded()
    f.members.get('h-demo')!.set('u-other', 'member')
    await expect(run(f, true)).rejects.toThrow('2 member(s)')
    expect(f.writes).toEqual([])
  })

  it('refuses two users with the demo email before any write', async () => {
    const f = seeded()
    f.users.set('dup', 'DEMO@loop.test')
    await expect(run(f, true)).rejects.toThrow('more than one user')
    expect(f.writes).toEqual([])
  })

  it('writes nothing when the fixtures are invalid', async () => {
    const f = seeded()
    const bad = broken()
    await expect(run(f, true, bad)).rejects.toThrow('unknown category caviar')
    expect(f.writes).toEqual([])
  })

  function broken(): Fixtures {
    return {
      ...DEMO_FIXTURES,
      active: [
        ['Spinach', 'caviar', 1, 'bag', 'fridge', null, null, null, 0],
        ...DEMO_FIXTURES.active.slice(1),
      ],
    }
  }
})

describe('seedDemo --apply: failures never empty the demo', () => {
  it('keeps the old rows when the inserted items do not match (duplicates, no delete)', async () => {
    const f = seeded()
    f.hooks.insertItems = (rows) => rows.slice(1).map((r, i) => ({ ...r, id: `n${i}` }))
    await expect(run(f, true)).rejects.toThrow(/do not match[\s\S]*nothing was deleted/)
    expect(f.writes).toEqual(['insertItems 53'])
    expect(demoHousehold(f).items.filter((r) => r.id.startsWith('old-'))).toHaveLength(3)
  })

  it('keeps the old rows when an inserted row comes back different', async () => {
    const f = seeded()
    f.hooks.insertItems = (rows) =>
      rows.map((r, i) => ({ ...r, id: `n${i}`, ...(i === 0 ? { quantity: 99 } : {}) }))
    await expect(run(f, true)).rejects.toThrow('do not match')
    expect(f.writes).toEqual(['insertItems 53'])
  })

  it('keeps the old rows when the shopping insert fails; a re-run converges', async () => {
    const f = seeded()
    f.hooks.insertShopping = () => {
      throw new Error('insert failed')
    }
    await expect(run(f, true)).rejects.toThrow('insert failed')
    expect(f.writes).toEqual(['insertItems 53', 'insertShopping 5'])
    expect(demoHousehold(f).items).toHaveLength(56) // 3 old + 53 new: duplicates, never empty
    expect(demoHousehold(f).shopping.map((r) => r.name)).toEqual([
      'Milk',
      'Bananas',
      'Greek yogurt',
      'Oats',
      'Lemons',
    ])

    delete f.hooks.insertShopping
    f.writes.length = 0
    await run(f, true)
    expect(f.writes.slice(0, 4)).toEqual([
      'insertItems 53',
      'insertShopping 5',
      'deleteItems 56',
      'deleteShopping 5',
    ])
    expect(demoHousehold(f).items).toHaveLength(53)
    expect(demoHousehold(f).shopping).toHaveLength(5)
  })

  it('refuses to delete if the household gains a member after the inserts', async () => {
    const f = seeded()
    f.hooks.afterInsertItems = () => f.members.get('h-demo')!.set('u-other', 'member')
    await expect(run(f, true)).rejects.toThrow('2 member(s)')
    expect(f.writes).toEqual(['insertItems 53', 'insertShopping 5'])
    expect(f.writes).not.toContain('setPassword demo')
  })

  it('stops and reports duplicates when fewer old rows are deleted than recorded', async () => {
    const f = seeded()
    f.hooks.deleteItems = () => 1
    await expect(run(f, true)).rejects.toThrow('deleted 1 of 3 old items')
    expect(f.writes).toEqual(['insertItems 53', 'insertShopping 5', 'deleteItems 3'])
    expect(f.writes).not.toContain('setPassword demo')
  })

  it('reports rows that appeared during the run instead of claiming success', async () => {
    const f = seeded()
    f.hooks.afterInsertItems = () =>
      f.items.push({
        id: 'late',
        household_id: 'h-demo',
        name: 'Added by the app',
        status: 'active',
      })
    await expect(run(f, true)).rejects.toThrow('rows other than the ones just seeded')
    expect(f.items.find((r) => r.id === 'late')).toBeTruthy() // never deleted: not recorded
    expect(f.writes).not.toContain('setPassword demo')
  })
})

describe('seedDemo --apply: the household must still hold the planned rows (fail-closed)', () => {
  const item = (id: string, status: string) => ({ id, household_id: 'h-demo', name: id, status })

  it.each([
    [
      'an item added',
      (f: FakeSeed) =>
        (f.hooks.beforeItemsRead = (n) => n === 2 && f.items.push(item('late', 'active'))),
      'demo items changed between the plan and --apply: 1 added (late (active))',
    ],
    [
      'an item removed',
      (f: FakeSeed) =>
        (f.hooks.beforeItemsRead = (n) =>
          n === 2 &&
          f.items.splice(
            f.items.findIndex((r) => r.id === 'old-Milk'),
            1,
          )),
      '1 removed (old-Milk (used))',
    ],
    [
      'an item marked used',
      (f: FakeSeed) =>
        (f.hooks.beforeItemsRead = (n) =>
          n === 2 && (f.items.find((r) => r.id === 'old-Spinach')!.status = 'used')),
      '1 changed (old-Spinach (used))',
    ],
    [
      'a shopping entry checked off',
      (f: FakeSeed) =>
        (f.hooks.beforeShoppingRead = (n) =>
          n === 2 && (f.shopping.find((r) => r.id === 'old-Milk')!.is_checked = true)),
      'demo shopping entries changed between the plan and --apply: 1 changed (Milk (checked))',
    ],
    [
      'a shopping entry added',
      (f: FakeSeed) =>
        (f.hooks.beforeShoppingRead = (n) =>
          n === 2 &&
          f.shopping.push({ id: 'late', household_id: 'h-demo', name: 'Late', is_checked: false })),
      '1 added (Late)',
    ],
  ])('refuses before any write, the account included, when %s', async (_label, change, reason) => {
    const f = seeded()
    change(f)
    await expect(run(f, true)).rejects.toThrow(reason)
    expect(f.writes).toEqual([])
  })

  it('never deletes a row the plan did not show', async () => {
    const f = seeded()
    f.hooks.beforeItemsRead = (n) => n === 2 && f.items.push(item('late', 'active'))
    await expect(run(f, true)).rejects.toThrow('Nothing was inserted or deleted')
    expect(demoHousehold(f).items.map((r) => r.id)).toEqual([
      'old-Spinach',
      'old-Milk',
      'old-Labneh',
      'late',
    ])
  })

  it('refuses if the demo account appears between the plan and apply (no createUser)', async () => {
    const f = fakeStore()
    await expect(
      seedDemo(f.store, {
        target: TARGET,
        apply: true,
        today: TODAY,
        log: (l) => l.startsWith('Plan:') && f.signUp('demo', 'demo@loop.test'),
      }),
    ).rejects.toThrow('demo account changed between the plan and --apply')
    expect(f.writes).toEqual([])
  })

  it('refuses if the default household was switched between the plan and apply', async () => {
    const f = seeded()
    await expect(
      seedDemo(f.store, {
        target: TARGET,
        apply: true,
        today: TODAY,
        log: (l) => {
          if (!l.startsWith('Plan:')) return
          f.households.set('h-new', 'New home')
          f.members.set('h-new', new Map([['demo', 'owner']]))
          f.defaults.set('demo', 'h-new')
        },
      }),
    ).rejects.toThrow('demo household changed between the plan and --apply')
    expect(f.writes).toEqual([])
  })

  it('a new account: its new household must be empty, else nothing but the account is written', async () => {
    const f = fakeStore()
    // The plan reads no rows (no household yet); the 1st read is the recheck of the new
    // household (h-u1, made by the sign-up), where a stray row is put first.
    f.hooks.beforeItemsRead = (n) =>
      n === 1 &&
      f.items.push({ id: 'stray', household_id: 'h-u1', name: 'stray', status: 'active' })
    await expect(run(f, true)).rejects.toThrow('1 added (stray (active))')
    expect(f.writes).toEqual(['createUser demo@loop.test'])
  })
})

describe('seedDemo --expect-plan: binds the apply to a reviewed dry run', () => {
  const apply = (f: FakeSeed, expectPlan: string, today = TODAY) =>
    seedDemo(f.store, { target: TARGET, apply: true, expectPlan, today })

  it('prints the fingerprint; an unchanged plan applies', async () => {
    const f = seeded()
    const lines: string[] = []
    const dry = await seedDemo(f.store, {
      target: TARGET,
      apply: false,
      today: TODAY,
      log: (l) => lines.push(l),
    })
    expect(dry.fingerprint).toMatch(/^[0-9a-f]{16}$/)
    expect(lines).toContain(`Plan:      ${dry.fingerprint}`)
    expect(lines.join('\n')).toContain(`--expect-plan=${dry.fingerprint}`)
    expect((await run(f, false)).fingerprint).toBe(dry.fingerprint)
    const report = await apply(f, dry.fingerprint)
    expect(report).toMatchObject({ applied: true, deleted: { items: 3, shopping: 5 } })
  })

  it.each([
    [
      'an item is added',
      (f: FakeSeed) => f.items.push({ id: 'n', household_id: 'h-demo', status: 'active' }),
    ],
    [
      'an item changes status',
      (f: FakeSeed) => (f.items.find((r) => r.id === 'old-Spinach')!.status = 'discarded'),
    ],
    [
      'a shopping entry is renamed',
      (f: FakeSeed) => (f.shopping.find((r) => r.id === 'old-Oats')!.name = 'Rolled oats'),
    ],
  ])('refuses, writing nothing, when %s after the dry run', async (_label, change) => {
    const f = seeded()
    const { fingerprint } = await run(f, false)
    change(f)
    await expect(apply(f, fingerprint)).rejects.toThrow(`not the expected ${fingerprint}`)
    expect(f.writes).toEqual([])
  })

  it('refuses when the dates moved on (dry run yesterday, apply today)', async () => {
    const f = seeded()
    const yesterday = new Date(2026, 11, 8, 12)
    const { fingerprint } = await seedDemo(f.store, {
      target: TARGET,
      apply: false,
      today: yesterday,
    })
    await expect(apply(f, fingerprint)).rejects.toThrow('the date) changed')
    expect(f.writes).toEqual([])
  })

  it('works for a demo account that does not exist yet', async () => {
    const f = fakeStore()
    const { fingerprint } = await run(f, false)
    await apply(f, fingerprint)
    expect(f.writes[0]).toBe('createUser demo@loop.test')
  })
})

describe('seedDemo --apply: inserted numeric columns may come back as strings', () => {
  const asStrings = (f: FakeSeed, change: (q: string, i: number) => string = (q) => q) =>
    (f.hooks.insertItems = (rows) =>
      rows.map((r, i) => ({
        ...r,
        id: `n${i}`,
        quantity: change(r.quantity.toFixed(2), i) as unknown as number,
        purchase_price: (r.purchase_price === null
          ? null
          : r.purchase_price.toFixed(3)) as unknown as number | null,
      })))

  it('accepts "1.50" for 1.5 and "0.450" for 0.45 (compared with Number())', async () => {
    const f = seeded()
    asStrings(f)
    const report = await run(f, true)
    expect(report).toMatchObject({ applied: true, inserted: { items: 53, shopping: 5 } })
  })

  it('still refuses a numeric string with a different value', async () => {
    const f = seeded()
    asStrings(f, (q, i) => (i === 3 ? '99.00' : q))
    await expect(run(f, true)).rejects.toThrow('do not match')
    expect(f.writes).toEqual(['insertItems 53'])
  })
})

describe('seedDemo --apply: a delete that fails part-way is reported, never hidden', () => {
  it('items: says how many went and that the old shopping list is also still there', async () => {
    const f = seeded()
    f.hooks.deleteItems = (ids) => {
      f.items.splice(
        f.items.findIndex((r) => r.id === ids[0]),
        1,
      )
      throw new SeedDeleteFailed('items', 1, ids.length, new Error('connection reset'))
    }
    await expect(run(f, true)).rejects.toThrow(
      'deleted 1 of 3 old items before the delete failed (connection reset); the rest ' +
        '(and all 5 old shopping entries) remain as duplicates: re-run with --apply',
    )
    expect(f.writes).toEqual(['insertItems 53', 'insertShopping 5', 'deleteItems 3'])
    expect(demoHousehold(f).items).toHaveLength(55)

    delete f.hooks.deleteItems
    f.writes.length = 0
    await run(f, true)
    expect(f.writes).toContain('deleteItems 55')
    expect(demoHousehold(f).items).toHaveLength(53)
    expect(demoHousehold(f).shopping).toHaveLength(5)
  })

  it('shopping: reported with the count, and the account is not touched', async () => {
    const f = seeded()
    f.hooks.deleteShopping = (ids) => {
      throw new SeedDeleteFailed('shopping_list_items', 0, ids.length, new Error('timeout'))
    }
    await expect(run(f, true)).rejects.toThrow(
      'deleted 0 of 5 old shopping entries before the delete failed (timeout); the rest remain as duplicates',
    )
    expect(f.writes).not.toContain('setPassword demo')
  })

  it('an untyped error: the count is reported as unknown', async () => {
    const f = seeded()
    f.hooks.deleteItems = () => {
      throw new Error('boom')
    }
    await expect(run(f, true)).rejects.toThrow('deleted an unknown number of 3 old items')
  })
})

describe('scripts/seed-demo.ts wiring (source check)', () => {
  const source = readFileSync('scripts/seed-demo.ts', 'utf8')

  it('checks arguments and target before creating the only client', () => {
    const args = source.indexOf('parseSeedArgs(process.argv')
    const target = source.indexOf('resolveSeedTarget(readEnvFile(), process.env)')
    const client = source.indexOf('createClient(target.url, target.secretKey')
    expect(args).toBeGreaterThan(-1)
    expect(target).toBeGreaterThan(args)
    expect(client).toBeGreaterThan(target)
    expect(source.match(/createClient\(/g)).toHaveLength(1)
  })

  it('reads no variable directly and makes no write of its own', () => {
    expect(source).not.toMatch(/process\.env\.[A-Z_]+/)
    expect(source).not.toMatch(/\.(insert|delete|update|upsert)\(|admin\.auth\.admin/)
  })

  it('is a dry run unless --apply is passed', () => {
    expect(readFileSync('package.json', 'utf8')).toMatch(
      /"seed:demo": "node --env-file=\.env\.local scripts\/seed-demo\.ts"/,
    )
  })
})
