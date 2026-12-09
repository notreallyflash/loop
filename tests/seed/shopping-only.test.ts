/**
 * Offline tests of `seed:demo -- --shopping-only` (seedShoppingList in scripts/seed-core.ts):
 * it may change ONLY the demo household's shopping_list_items. Nothing here creates a Supabase
 * client or reads .env.local.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  SeedDeleteFailed,
  SeedRefused,
  seedShoppingList,
  SHOPPING_ONLY_METHODS,
  shoppingOnlyStore,
  type SeedStore,
  type ShoppingSeedStore,
} from '../../scripts/seed-core.ts'
import type { ShoppingEntry } from '../../scripts/demo-data.ts'
import { demoHousehold, seeded, TARGET, type FakeSeed } from './fake-store.ts'

const EXPECTED = [
  { name: 'Lettuce', category_id: 'c-vegetables', is_checked: false },
  { name: 'Chicken thighs', category_id: 'c-meat', is_checked: false },
  { name: 'Oats', category_id: 'c-grains', is_checked: false },
  { name: 'Greek yogurt', category_id: 'c-dairy', is_checked: false },
  { name: 'Lemons', category_id: 'c-fruit', is_checked: true },
]
const OLD_NAMES = ['Milk', 'Bananas', 'Greek yogurt', 'Oats', 'Lemons']

/** The demo list as name, category and checked state, in stored order. */
const demoList = (f: FakeSeed) =>
  demoHousehold(f).shopping.map(({ name, category_id, is_checked }) => ({
    name,
    category_id,
    is_checked,
  }))
const otherEntry = (f: FakeSeed) => JSON.stringify(f.shopping.find((r) => r.id === 'other-entry'))

/** The real store with every item and account method replaced by a trap. */
function trapped(f: FakeSeed): SeedStore {
  const trap = (name: string) => async () => {
    throw new Error(`shopping-only mode called ${name}`)
  }
  return {
    ...f.store,
    items: trap('items'),
    insertItems: trap('insertItems'),
    deleteItems: trap('deleteItems'),
    createUser: trap('createUser'),
    setPassword: trap('setPassword'),
  }
}

const run = (
  f: FakeSeed,
  apply: boolean,
  options: { shopping?: readonly ShoppingEntry[]; log?: (l: string) => void } = {},
) => seedShoppingList(shoppingOnlyStore(trapped(f)), { target: TARGET, apply, ...options })

/** Runs, then checks nothing but the demo shopping list changed. */
async function runPreserving(f: FakeSeed, apply: boolean) {
  const untouched = f.untouched()
  const other = otherEntry(f)
  const report = await run(f, apply)
  expect(f.untouched()).toBe(untouched)
  expect(otherEntry(f)).toBe(other)
  return report
}

describe('shoppingOnlyStore: inventory and account methods do not exist on it', () => {
  it('has exactly the read methods and the two shopping-list writes', () => {
    const store = shoppingOnlyStore(seeded().store)
    expect(Object.keys(store).sort()).toEqual([...SHOPPING_ONLY_METHODS].sort())
    for (const forbidden of ['items', 'insertItems', 'deleteItems', 'createUser', 'setPassword'])
      expect(forbidden in store, forbidden).toBe(false)
  })

  it('still reads and writes through the real store', async () => {
    const f = seeded()
    const store: ShoppingSeedStore = shoppingOnlyStore(f.store)
    expect(await store.shopping('h-demo')).toHaveLength(5)
  })
})

describe('seedShoppingList never calls an item or account method, even when given them', () => {
  it.each([false, true])(
    'apply=%s with the full store, every such method a trap',
    async (apply) => {
      const f = seeded()
      const untouched = f.untouched()
      await seedShoppingList(trapped(f), { target: TARGET, apply })
      expect(f.untouched()).toBe(untouched)
      if (apply) expect(demoList(f)).toEqual(EXPECTED)
    },
  )
})

describe('--shopping-only dry run (the default)', () => {
  it('changes nothing at all and reports the plan', async () => {
    const f = seeded()
    const shoppingBefore = JSON.stringify(f.shopping)
    const lines: string[] = []
    const untouched = f.untouched()
    const report = await run(f, false, { log: (l) => lines.push(l) })
    expect(f.writes).toEqual([])
    expect(JSON.stringify(f.shopping)).toBe(shoppingBefore)
    expect(f.untouched()).toBe(untouched)
    expect(report).toMatchObject({
      applied: false,
      target: 'http://127.0.0.1:55321',
      userId: 'demo',
      household: { id: 'h-demo', name: "Noor's home" },
      planned: EXPECTED.map(({ name, is_checked }) => ({ name, is_checked })),
    })
    expect(report.existing.map((r) => r.name)).toEqual(OLD_NAMES)
    const text = lines.join('\n')
    expect(text).toContain('shopping list only')
    expect(text).toContain(
      'Existing:  5 entries: Milk, Bananas, Greek yogurt, Oats, Lemons (checked)',
    )
    expect(text).toContain(
      'Insert:    5 entries: Lettuce, Chicken thighs, Oats, Greek yogurt, Lemons (checked)',
    )
    expect(text).toContain('Dry run: nothing was written')
    expect(text).not.toContain(TARGET.secretKey)
  })
})

describe('--shopping-only --apply', () => {
  it('replaces only the demo shopping list: insert, verify, then delete the recorded entries', async () => {
    const f = seeded()
    const report = await runPreserving(f, true)
    expect(f.writes).toEqual(['insertShopping 5', 'deleteShopping 5'])
    expect(demoList(f)).toEqual(EXPECTED)
    expect(demoHousehold(f).shopping.some((r) => r.id.startsWith('old-'))).toBe(false)
    expect(report).toMatchObject({ applied: true, inserted: 5, deleted: 5 })
  })

  it('keeps every inventory row byte-for-byte, and the account, profile and household', async () => {
    const f = seeded()
    const items = JSON.stringify(f.items)
    const password = f.passwords.get('demo')
    await run(f, true)
    expect(JSON.stringify(f.items)).toBe(items)
    expect(f.passwords.get('demo')).toBe(password)
    expect(f.users.get('demo')).toBe('demo@loop.test')
    expect(f.defaults.get('demo')).toBe('h-demo')
    expect([...f.members.get('h-demo')!]).toEqual([['demo', 'owner']])
    expect(f.households.get('h-demo')).toBe("Noor's home")
  })

  it('is repeatable: a re-run gives the same five entries, no duplicates', async () => {
    const f = seeded()
    await runPreserving(f, true)
    await runPreserving(f, true)
    await runPreserving(f, true)
    expect(demoList(f)).toEqual(EXPECTED)
  })

  it('works from an empty list (deletes nothing)', async () => {
    const f = seeded()
    f.shopping.splice(0, f.shopping.length, ...f.shopping.filter((r) => r.id === 'other-entry'))
    await runPreserving(f, true)
    expect(f.writes).toEqual(['insertShopping 5'])
    expect(demoList(f)).toEqual(EXPECTED)
  })
})

describe('--shopping-only: account and household guards', () => {
  it.each([
    ['the demo user does not exist', (f: FakeSeed) => f.users.delete('demo'), 'never creates it'],
    [
      'two users have the demo email',
      (f: FakeSeed) => f.users.set('dup', 'DEMO@loop.test'),
      'more than one user',
    ],
    [
      'the household has another member',
      (f: FakeSeed) => f.members.get('h-demo')!.set('u-other', 'member'),
      '2 member(s)',
    ],
    [
      'the demo user is only a member',
      (f: FakeSeed) => f.members.get('h-demo')!.set('demo', 'member'),
      'does not own',
    ],
    [
      'there is no default household',
      (f: FakeSeed) => f.defaults.set('demo', null),
      'no default household',
    ],
    [
      'the default is another household',
      (f: FakeSeed) => f.defaults.set('demo', 'h-u-other'),
      '1 member(s)',
    ],
  ])('refuses when %s, in dry run and apply, writing nothing', async (_label, change, reason) => {
    for (const apply of [false, true]) {
      const f = seeded()
      change(f)
      await expect(run(f, apply)).rejects.toThrow(reason)
      expect(f.writes).toEqual([])
      expect(demoHousehold(f).shopping.map((r) => r.name)).toEqual(OLD_NAMES)
    }
  })
})

describe('--shopping-only: fixtures validated before any write', () => {
  const entries = (change: (e: [string, string, boolean][]) => void) => {
    const e = EXPECTED.map(
      (r) => [r.name, r.category_id.slice(2), r.is_checked] as [string, string, boolean],
    )
    change(e)
    return e
  }

  it.each([
    ['an unknown category', entries((e) => (e[0]![1] = 'caviar')), 'unknown category caviar'],
    ['a missing entry', entries((e) => e.pop()), '4 shopping records, expected 5'],
    ['an extra entry', entries((e) => e.push(['Salt', 'other', false])), '6 shopping records'],
    ['a blank name', entries((e) => (e[0]![0] = ' ')), 'shopping 1: name'],
    ['a duplicate name', entries((e) => (e[1]![0] = 'lettuce')), 'not unique'],
  ])('refuses %s', async (_label, shopping, reason) => {
    const f = seeded()
    await expect(run(f, true, { shopping })).rejects.toThrow(reason)
    expect(f.writes).toEqual([])
  })

  it('refuses duplicate category slugs in the database', async () => {
    const f = seeded()
    f.categories.push({ id: 'c-x', slug: 'fruit' })
    await expect(run(f, true)).rejects.toThrow('category fruit is not unique')
    expect(f.writes).toEqual([])
  })
})

describe('--shopping-only: failures keep the old entries', () => {
  it('deletes nothing when fewer entries are inserted than expected', async () => {
    const f = seeded()
    f.hooks.insertShopping = (rows) => rows.slice(1).map((r, i) => ({ ...r, id: `n${i}` }))
    const untouched = f.untouched()
    await expect(run(f, true)).rejects.toThrow(/do not match[\s\S]*no old entry was deleted/)
    expect(f.writes).toEqual(['insertShopping 5'])
    expect(demoHousehold(f).shopping.filter((r) => r.id.startsWith('old-'))).toHaveLength(5)
    expect(f.untouched()).toBe(untouched)
  })

  it('deletes nothing when an inserted entry comes back with the wrong checked state', async () => {
    const f = seeded()
    f.hooks.insertShopping = (rows) =>
      rows.map((r, i) => ({ ...r, id: `n${i}`, is_checked: i === 4 ? false : r.is_checked }))
    await expect(run(f, true)).rejects.toThrow('do not match')
    expect(f.writes).toEqual(['insertShopping 5'])
  })

  it('deletes nothing when the insert itself fails', async () => {
    const f = seeded()
    f.hooks.insertShopping = () => {
      throw new Error('insert failed')
    }
    await expect(run(f, true)).rejects.toThrow('insert failed')
    expect(demoHousehold(f).shopping.map((r) => r.name)).toEqual(OLD_NAMES)
  })

  it('deletes nothing if the household gains a member after the insert', async () => {
    const f = seeded()
    f.hooks.afterInsertShopping = () => f.members.get('h-demo')!.set('u-other', 'member')
    await expect(run(f, true)).rejects.toThrow('2 member(s)')
    expect(f.writes).toEqual(['insertShopping 5'])
    expect(demoHousehold(f).shopping.filter((r) => r.id.startsWith('old-'))).toHaveLength(5)
  })

  it('reports a partial delete accurately, naming the duplicates left; a re-run converges', async () => {
    const f = seeded()
    f.hooks.deleteShopping = () => 2 // only Milk and Bananas go
    const untouched = f.untouched()
    await expect(run(f, true)).rejects.toThrow(
      'deleted 2 of 5 old entries; 3 remain as duplicates (Greek yogurt, Oats, Lemons (checked))',
    )
    expect(f.untouched()).toBe(untouched)
    expect(demoHousehold(f).shopping).toHaveLength(8) // 3 old + 5 new

    delete f.hooks.deleteShopping
    f.writes.length = 0
    await runPreserving(f, true)
    expect(f.writes).toEqual(['insertShopping 5', 'deleteShopping 8'])
    expect(demoList(f)).toEqual(EXPECTED)
  })

  it('does not claim success if an entry appears during the run (and never deletes it)', async () => {
    const f = seeded()
    f.hooks.afterInsertShopping = () => {
      delete f.hooks.afterInsertShopping
      f.shopping.push({
        id: 'late',
        household_id: 'h-demo',
        name: 'Added in the app',
        is_checked: false,
      })
    }
    await expect(run(f, true)).rejects.toThrow('not exactly the fixture')
    expect(f.shopping.find((r) => r.id === 'late')).toBeTruthy()
  })
})

describe('--shopping-only --apply: the list must still be the planned one (fail-closed)', () => {
  /** Changes the store between the plan's read (1st) and the apply's recheck (2nd). */
  const between = (f: FakeSeed, change: () => void) => {
    f.hooks.beforeShoppingRead = (n) => n === 2 && change()
  }

  it.each([
    [
      'an entry added in the app',
      (f: FakeSeed) =>
        f.shopping.push({
          id: 'late',
          household_id: 'h-demo',
          created_by: 'demo',
          category_id: 'c-other',
          name: 'Added in the app',
          is_checked: false,
        }),
      '1 added (Added in the app)',
    ],
    [
      'an entry removed',
      (f: FakeSeed) =>
        f.shopping.splice(
          f.shopping.findIndex((r) => r.id === 'old-Oats'),
          1,
        ),
      '1 removed (Oats)',
    ],
    [
      'an entry checked off',
      (f: FakeSeed) => (f.shopping.find((r) => r.id === 'old-Milk')!.is_checked = true),
      '1 changed (Milk (checked))',
    ],
    [
      'an entry renamed',
      (f: FakeSeed) => (f.shopping.find((r) => r.id === 'old-Milk')!.name = 'Oat milk'),
      '1 changed (Oat milk)',
    ],
    [
      'an entry moved to another category',
      (f: FakeSeed) => (f.shopping.find((r) => r.id === 'old-Oats')!.category_id = 'c-other'),
      '1 changed (Oats)',
    ],
  ])('refuses before any write when %s', async (_label, change, detail) => {
    const f = seeded()
    between(f, () => change(f))
    const untouched = f.untouched()
    const err = await run(f, true).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(SeedRefused)
    expect((err as Error).message).toContain('shopping list changed between the plan and --apply')
    expect((err as Error).message).toContain(detail)
    expect((err as Error).message).toContain('Nothing was inserted or deleted')
    expect(f.writes).toEqual([])
    expect(f.untouched()).toBe(untouched)
  })

  it('never deletes an entry the plan did not show: the added entry is still there', async () => {
    const f = seeded()
    between(f, () =>
      f.shopping.push({ id: 'late', household_id: 'h-demo', name: 'Late', is_checked: false }),
    )
    await expect(run(f, true)).rejects.toThrow('1 added (Late)')
    expect(demoHousehold(f).shopping.map((r) => r.id)).toContain('late')
    expect(demoHousehold(f).shopping).toHaveLength(6)
  })

  it('lists several differences at once', async () => {
    const f = seeded()
    between(f, () => {
      f.shopping.find((r) => r.id === 'old-Lemons')!.is_checked = false
      f.shopping.splice(
        f.shopping.findIndex((r) => r.id === 'old-Bananas'),
        1,
      )
      f.shopping.push({ id: 'x', household_id: 'h-demo', name: 'Salt', is_checked: false })
    })
    await expect(run(f, true)).rejects.toThrow(
      /1 added \(Salt\); 1 removed \(Bananas\); 1 changed \(Lemons\)/,
    )
    expect(f.writes).toEqual([])
  })

  it('ignores changes in another household', async () => {
    const f = seeded()
    between(f, () => (f.shopping.find((r) => r.id === 'other-entry')!.name = 'Changed'))
    await run(f, true)
    expect(demoList(f)).toEqual(EXPECTED)
  })

  it('refuses if the default household was switched between plan and apply', async () => {
    const f = seeded()
    const lines: string[] = []
    await expect(
      run(f, true, {
        log: (l) => {
          lines.push(l)
          if (!l.startsWith('Plan:')) return
          f.households.set('h-new', 'New home')
          f.members.set('h-new', new Map([['demo', 'owner']]))
          f.defaults.set('demo', 'h-new')
        },
      }),
    ).rejects.toThrow('demo household changed between the plan and --apply')
    expect(f.writes).toEqual([])
  })

  it('refuses if the demo account was replaced between plan and apply', async () => {
    const f = seeded()
    await expect(
      run(f, true, {
        log: (l) => {
          if (!l.startsWith('Plan:')) return
          f.users.delete('demo')
          f.signUp('demo-2', 'demo@loop.test')
        },
      }),
    ).rejects.toThrow('demo account changed between the plan and --apply')
    expect(f.writes).toEqual([])
  })
})

describe('--shopping-only --expect-plan: binds the apply to a reviewed dry run', () => {
  const withPlan = (f: FakeSeed, expectPlan: string) =>
    seedShoppingList(shoppingOnlyStore(trapped(f)), { target: TARGET, apply: true, expectPlan })

  it('prints a 16-hex fingerprint in the dry run; the same state gives the same one', async () => {
    const f = seeded()
    const lines: string[] = []
    const a = await run(f, false, { log: (l) => lines.push(l) })
    const b = await run(f, false)
    expect(a.fingerprint).toMatch(/^[0-9a-f]{16}$/)
    expect(b.fingerprint).toBe(a.fingerprint)
    expect(lines).toContain(`Plan:      ${a.fingerprint}`)
    expect(lines.join('\n')).toContain(`--expect-plan=${a.fingerprint}`)
    expect(f.writes).toEqual([])
  })

  it('applies when the plan is unchanged since the dry run', async () => {
    const f = seeded()
    const { fingerprint } = await run(f, false)
    const report = await withPlan(f, fingerprint)
    expect(report).toMatchObject({ applied: true, inserted: 5, deleted: 5, fingerprint })
    expect(demoList(f)).toEqual(EXPECTED)
  })

  it.each([
    [
      'an entry is added',
      (f: FakeSeed) =>
        f.shopping.push({ id: 'n', household_id: 'h-demo', name: 'N', is_checked: false }),
    ],
    [
      'an entry is checked',
      (f: FakeSeed) => (f.shopping.find((r) => r.id === 'old-Oats')!.is_checked = true),
    ],
    [
      'an entry is removed',
      (f: FakeSeed) =>
        f.shopping.splice(
          f.shopping.findIndex((r) => r.id === 'old-Milk'),
          1,
        ),
    ],
    [
      'the household is switched',
      (f: FakeSeed) => {
        f.households.set('h-new', 'New home')
        f.members.set('h-new', new Map([['demo', 'owner']]))
        f.defaults.set('demo', 'h-new')
      },
    ],
  ])('refuses, writing nothing, when %s after the dry run', async (_label, change) => {
    const f = seeded()
    const { fingerprint } = await run(f, false)
    change(f)
    await expect(withPlan(f, fingerprint)).rejects.toThrow(`not the expected ${fingerprint}`)
    expect(f.writes).toEqual([])
  })

  it('refuses a fingerprint from a different fixture', async () => {
    const f = seeded()
    const other = EXPECTED.map(
      (r, i) => [i === 0 ? 'Rocket' : r.name, r.category_id.slice(2), r.is_checked] as const,
    )
    const { fingerprint } = await run(f, false, { shopping: other })
    await expect(withPlan(f, fingerprint)).rejects.toThrow('not the expected')
    expect(f.writes).toEqual([])
  })

  it('is not derived from the secret key or password', async () => {
    const f = seeded()
    const a = await run(f, false)
    const b = await seedShoppingList(shoppingOnlyStore(trapped(f)), {
      target: { ...TARGET, secretKey: 'sb_secret_other', password: 'another-password' },
      apply: false,
    })
    expect(b.fingerprint).toBe(a.fingerprint)
  })
})

describe('--shopping-only: a delete that fails part-way is reported, never hidden', () => {
  /** Deletes the first `n` of the requested ids, then fails like the adapter does. */
  const failAfter = (f: FakeSeed, n: number, error: Error) => {
    f.hooks.deleteShopping = (ids) => {
      const gone = new Set(ids.slice(0, n))
      f.shopping.splice(0, f.shopping.length, ...f.shopping.filter((r) => !gone.has(r.id)))
      throw new SeedDeleteFailed('shopping_list_items', n, ids.length, error)
    }
  }

  it('says how many went and names the old entries left as duplicates; a re-run converges', async () => {
    const f = seeded()
    failAfter(f, 2, new Error('connection reset'))
    const untouched = f.untouched()
    await expect(run(f, true)).rejects.toThrow(
      'deleted 2 of 5 old entries before the delete failed (connection reset); ' +
        '3 remain as duplicates (Greek yogurt, Oats, Lemons (checked)): re-run with --apply',
    )
    expect(f.untouched()).toBe(untouched)
    expect(demoHousehold(f).shopping).toHaveLength(8)

    delete f.hooks.deleteShopping
    f.writes.length = 0
    await runPreserving(f, true)
    expect(f.writes).toEqual(['insertShopping 5', 'deleteShopping 8'])
    expect(demoList(f)).toEqual(EXPECTED)
  })

  it('an untyped store error: the count is unknown, the remaining entries are still named', async () => {
    const f = seeded()
    f.hooks.deleteShopping = () => {
      throw new Error('boom')
    }
    await expect(run(f, true)).rejects.toThrow(
      'deleted an unknown number of 5 old entries before the delete failed (boom); ' +
        '5 remain as duplicates (Milk, Bananas, Greek yogurt, Oats, Lemons (checked))',
    )
  })

  it('never prints a key-like token from the error', async () => {
    const f = seeded()
    failAfter(f, 0, new Error(`denied for ${TARGET.secretKey}`))
    const err = (await run(f, true).catch((e: unknown) => e)) as Error
    expect(err.message).not.toContain(TARGET.secretKey)
    expect(err.message).toContain('[redacted]')
  })
})

describe('scripts/seed-demo.ts wiring for --shopping-only (source check)', () => {
  const source = readFileSync('scripts/seed-demo.ts', 'utf8')

  it('resolves the target before the mode is chosen, and hands shopping-only the narrow store', () => {
    expect(source.indexOf('resolveSeedTarget(')).toBeLessThan(source.indexOf('if (shoppingOnly)'))
    expect(source).toMatch(
      /if \(shoppingOnly\)\s+await seedShoppingList\(shoppingOnlyStore\(store\),/,
    )
  })

  it('passes --expect-plan through to both modes', () => {
    expect(source).toContain('const { apply, shoppingOnly, expectPlan } = parseSeedArgs(')
    expect(source).toMatch(
      /\{ target, apply, expectPlan, log \}\)\s+else await seedDemo\(store, \{/,
    )
    expect(source.match(/\{ target, apply, expectPlan, log \}/g)).toHaveLength(2)
  })

  it('refuses unknown or conflicting arguments for the mode', async () => {
    const { parseSeedArgs } = await import('../../scripts/seed-core.ts')
    expect(() => parseSeedArgs(['--shopping-only', '--apply', '--dry-run'])).toThrow(SeedRefused)
    expect(() => parseSeedArgs(['--shopping-only', '--items'])).toThrow(SeedRefused)
  })
})
