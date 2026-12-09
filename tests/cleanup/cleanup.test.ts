import { describe, expect, it } from 'vitest'
import {
  applyCleanup,
  checkCleanupTarget,
  CleanupRefused,
  parseCleanupArgs,
  planCleanup,
  cleanupRunUsers,
  type CleanupStore,
} from './cleanup.ts'

const RUN = 'lt-20261208t153012-1a2b3c4d'
const PREVIOUS_RUN = 'lt-20261207t090000-99999999'
const KEY = 'sb_secret_local-test-key'
const run = (label: string, runId = RUN) => `${runId}--${label}@loop.test`

/**
 * An in-memory store with the schema's cascades: deleting a household removes its memberships
 * and SETs NULL any profile defaulting to it; deleting a user removes its memberships and
 * profile. Every delete is recorded. `onDelete` lets a test change state mid-apply.
 */
function fakeStore() {
  const users = new Map<string, string>() // id -> email
  const members = new Map<string, Map<string, string>>() // household -> (user id -> role)
  const defaults = new Map<string, string | null>() // user -> default household
  const calls: string[] = []
  const hooks: { onDelete?: (call: string) => void } = {}

  const join = (household: string, userId: string, role = 'member') => {
    if (!members.has(household)) members.set(household, new Map())
    members.get(household)!.set(userId, role)
  }
  /** A signed-up user: its own household with it as owner, and that as its default. */
  const addUser = (id: string, email: string, household: string | null = `h-${id}`) => {
    users.set(id, email)
    defaults.set(id, household)
    if (household) join(household, id, 'owner')
  }

  const store: CleanupStore = {
    async listUsers() {
      return [...users].map(([id, email]) => ({ id, email }))
    },
    async getUser(userId) {
      const email = users.get(userId)
      return email === undefined ? null : { id: userId, email }
    },
    async householdsOf(userId) {
      return [...members].filter(([, m]) => m.has(userId)).map(([h]) => h)
    },
    async defaultHouseholdOf(userId) {
      return defaults.get(userId) ?? null
    },
    async membersOf(household) {
      return [...(members.get(household) ?? [])].map(([userId, role]) => ({ userId, role }))
    },
    async defaultUsersOf(household) {
      return [...defaults].filter(([, h]) => h === household).map(([u]) => u)
    },
    async deleteHousehold(household) {
      const call = `deleteHousehold ${household}`
      calls.push(call)
      if (!members.has(household)) return 0
      members.delete(household)
      for (const [user, h] of defaults) if (h === household) defaults.set(user, null)
      hooks.onDelete?.(call)
      return 1
    },
    async deleteUser(userId) {
      const call = `deleteUser ${userId}`
      calls.push(call)
      users.delete(userId)
      defaults.delete(userId)
      for (const m of members.values()) m.delete(userId)
      hooks.onDelete?.(call)
    },
  }
  return { store, users, members, defaults, calls, hooks, addUser, join }
}

/** Demo user, two users from this run, one from a previous run, one pre-run-ID E2E user. */
function seeded() {
  const f = fakeStore()
  f.addUser('demo', 'demo@loop.test', 'h-demo')
  f.addUser('u1', run('fatima-1'))
  f.addUser('u2', run('huda-2'))
  f.addUser('old', run('fatima-1', PREVIOUS_RUN))
  f.addUser('legacy', 'e2e-1765207812000-abcde@loop.test')
  return f
}

/**
 * The plan entry of a signed-up user who is sole owner of `households` and defaults to the
 * first one: what planCleanup records and applyCleanup compares against.
 */
const planned = (
  id: string,
  email: string,
  households: string[],
  defaultHousehold = households[0] ?? null,
) => ({
  id,
  email,
  households,
  defaultHousehold,
  state: Object.fromEntries(
    households.map((h) => [
      h,
      {
        members: [{ userId: id, role: 'owner' }],
        defaultUsers: h === defaultHousehold ? [id] : [],
      },
    ]),
  ),
})

const plan = (store: CleanupStore, runId = RUN) =>
  planCleanup(store, { runId, demoEmail: 'demo@loop.test' })

describe('checkCleanupTarget', () => {
  it.each([
    'http://127.0.0.1:55321',
    'http://localhost:55321',
    'http://[::1]:55321',
    'http://127.0.0.1:55321/',
  ])('accepts the local LOOP API at %s', (url) => {
    expect(checkCleanupTarget({ VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: KEY }).url).toMatch(
      /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):55321$/,
    )
  })

  it.each([
    ['the LOOP database port', 'http://127.0.0.1:55322', 'LOOP database'],
    ['the verification database', 'http://127.0.0.1:55326', 'verification database'],
    ['Studio', 'http://127.0.0.1:55323', 'Studio'],
    ['another local port', 'http://127.0.0.1:54321', 'port must be 55321'],
    ['no port', 'http://127.0.0.1', 'port must be 55321'],
    ['a hosted project', 'https://abcdefgh.supabase.co', 'local http'],
    ['a hosted project over http', 'http://abcdefgh.supabase.co:55321', 'loopback'],
    ['a LAN address', 'http://192.168.1.20:55321', 'loopback'],
    ['a look-alike host', 'http://127.0.0.1.example.com:55321', 'loopback'],
    ['credentials in the URL', 'http://user:pass@127.0.0.1:55321', '"@"'],
    ['a query', 'http://127.0.0.1:55321/?host=remote', '"?"'],
    ['a fragment', 'http://127.0.0.1:55321#x', '"#"'],
    ['a path', 'http://127.0.0.1:55321/rest/v1', 'path'],
    ['surrounding space', ' http://127.0.0.1:55321', 'spaces'],
    ['a database URL', 'postgresql://postgres:postgres@127.0.0.1:55322/postgres', '"@"'],
    ['nothing', '', 'not set'],
  ])('refuses %s', (_label, url, reason) => {
    expect(() => checkCleanupTarget({ VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: KEY })).toThrow(
      reason,
    )
  })

  it('refuses a missing or publishable key, without printing it', () => {
    const url = 'http://127.0.0.1:55321'
    expect(() => checkCleanupTarget({ VITE_SUPABASE_URL: url })).toThrow('SUPABASE_SECRET_KEY')
    const publishable = 'sb_publishable_abc123'
    let message = ''
    try {
      checkCleanupTarget({ VITE_SUPABASE_URL: url, SUPABASE_SECRET_KEY: publishable })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain('publishable key')
    expect(message).not.toContain(publishable)
  })
})

describe('parseCleanupArgs', () => {
  it('is a dry run unless --apply is given', () => {
    expect(parseCleanupArgs(['--run', RUN])).toEqual({ runId: RUN, apply: false })
    expect(parseCleanupArgs(['--run', RUN, '--apply'])).toEqual({ runId: RUN, apply: true })
    expect(parseCleanupArgs(['--apply', '--run', RUN])).toEqual({ runId: RUN, apply: true })
  })

  it.each([
    [[]],
    [['--apply']],
    [['--run']],
    [['--run', '--apply']],
    [['--run', 'lt-*']],
    [['--run', 'e2e-']],
    [['--run', RUN, '--run', PREVIOUS_RUN]],
    [['--run', RUN, '--apply', '--apply']],
    [['--run', RUN, '--all']],
    [['--run', RUN, '--latest']],
    [['--run', RUN, '--yes']],
    [[RUN]],
  ])('refuses %j', (argv) => {
    expect(() => parseCleanupArgs(argv)).toThrow(CleanupRefused)
  })
})

describe('planCleanup', () => {
  it('plans exactly this run’s users, nothing from other runs or before run IDs', async () => {
    const f = seeded()
    const p = await plan(f.store)
    expect(p.users).toEqual([
      planned('u1', run('fatima-1'), ['h-u1']),
      planned('u2', run('huda-2'), ['h-u2']),
    ])
    expect(p.refused).toEqual([])
    expect(p.demoHouseholds).toEqual(['h-demo'])
    expect(p.demoUserId).toBe('demo')
  })

  it('reads only: planning deletes nothing', async () => {
    const f = seeded()
    await plan(f.store)
    expect(f.calls).toEqual([])
  })

  it('finds a previous run only when that run is named', async () => {
    const f = seeded()
    expect((await plan(f.store, PREVIOUS_RUN)).users.map((u) => u.id)).toEqual(['old'])
  })

  it('finds nothing for a run that created nothing', async () => {
    const f = seeded()
    expect((await plan(f.store, 'lt-20261208t153013-00000000')).users).toEqual([])
  })

  it('refuses a user moved out of its own household (here into the demo one)', async () => {
    const f = seeded()
    f.join('h-demo', 'u1')
    f.members.delete('h-u1')
    const p = await plan(f.store)
    expect(p.users.map((u) => u.id)).toEqual(['u2'])
    expect(p.refused).toEqual([
      { email: run('fatima-1'), reason: 'its default household is not one it belongs to' },
    ])
  })

  it('refuses the demo household even as the user’s own default household', async () => {
    const f = fakeStore()
    f.addUser('demo', 'demo@loop.test', 'h-demo')
    f.addUser('u1', run('fatima-1'), 'h-demo') // joined the demo household and made it default
    const p = await plan(f.store)
    expect(p.users).toEqual([])
    expect(p.refused).toEqual([
      { email: run('fatima-1'), reason: 'household h-demo belongs to the demo user' },
    ])
  })

  it('refuses a household with more than one member, even two from the same run', async () => {
    const f = seeded()
    f.join('h-u1', 'u2') // u2 joined u1's household
    const p = await plan(f.store)
    expect(p.users).toEqual([])
    expect(p.refused.map((r) => r.reason)).toEqual([
      'household h-u1 has other members',
      'household h-u1 has other members',
    ])
  })

  it('plans a user with no household (its household was already removed)', async () => {
    const f = fakeStore()
    f.addUser('demo', 'demo@loop.test', 'h-demo')
    f.addUser('u1', run('fatima-1'), null)
    expect((await plan(f.store)).users).toEqual([planned('u1', run('fatima-1'), [])])
  })

  it('refuses everything when the demo user cannot be found', async () => {
    const f = fakeStore()
    f.addUser('u1', run('fatima-1'))
    await expect(plan(f.store)).rejects.toThrow('demo user was not found')
  })

  it('refuses everything when far more users match than one run creates', async () => {
    const f = fakeStore()
    f.addUser('demo', 'demo@loop.test', 'h-demo')
    for (let i = 0; i < 51; i++) f.addUser(`u${i}`, run(`user-${i}`))
    await expect(plan(f.store)).rejects.toThrow('51 users matched')
  })

  it('refuses a malformed run ID', async () => {
    await expect(
      planCleanup(seeded().store, { runId: 'lt-*', demoEmail: 'demo@loop.test' }),
    ).rejects.toThrow(CleanupRefused)
  })
})

describe('applyCleanup', () => {
  it('dry run (the default) deletes nothing', async () => {
    const f = seeded()
    const report = await applyCleanup(f.store, await plan(f.store), { apply: false })
    expect(report).toEqual({ applied: false, usersDeleted: [], householdsDeleted: [] })
    expect(f.calls).toEqual([])
    expect(f.users.size).toBe(5)
  })

  it('with --apply, deletes each household before its user, and only this run’s', async () => {
    const f = seeded()
    const report = await applyCleanup(f.store, await plan(f.store), { apply: true })
    expect(f.calls).toEqual([
      'deleteHousehold h-u1',
      'deleteUser u1',
      'deleteHousehold h-u2',
      'deleteUser u2',
    ])
    expect(report.usersDeleted).toEqual([run('fatima-1'), run('huda-2')])
    expect([...f.users.keys()]).toEqual(['demo', 'old', 'legacy'])
    expect(f.members.has('h-demo')).toBe(true)
  })

  it('stops if someone joined the household after the plan was made', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.join('h-u1', 'legacy')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow('other members')
    expect(f.calls).toEqual([])
  })

  it('stops if the demo user joined the household after the plan was made', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.join('h-u1', 'demo')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'household h-u1 belongs to the demo user',
    )
    expect(f.calls).toEqual([])
  })

  it('stops if the user joined another household after the plan was made', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.join('h-new', 'u1', 'owner')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'joined household h-new since the plan was made',
    )
    expect(f.calls).toEqual([])
  })

  it('stops at the first household that does not delete exactly one row', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.store.deleteHousehold = async (h) => {
      f.calls.push(`deleteHousehold ${h}`)
      return 0
    }
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow('removed 0 rows')
    expect(f.calls).toEqual(['deleteHousehold h-u1']) // its user is kept, nothing else is tried
  })

  it('refuses a tampered plan that names a user from another run', async () => {
    const f = seeded()
    const p = await plan(f.store)
    p.users.push(planned('old', run('fatima-1', PREVIOUS_RUN), ['h-old']))
    p.users.reverse()
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'does not belong to run',
    )
    expect(f.calls).toEqual([])
  })
})

/** u1 of this run with two households of its own: its default, and a second it created. */
function twoHouseholds() {
  const f = seeded()
  f.join('h-u1b', 'u1', 'owner')
  return f
}

describe('users with more than one household', () => {
  it('plans every household the user is a member of, not only its default', async () => {
    const p = await plan(twoHouseholds().store)
    expect(p.users[0]).toEqual(planned('u1', run('fatima-1'), ['h-u1', 'h-u1b']))
  })

  it('deletes every one of them before the user, and leaves no household of the user behind', async () => {
    const f = twoHouseholds()
    const report = await applyCleanup(f.store, await plan(f.store), { apply: true })
    expect(f.calls.slice(0, 3)).toEqual([
      'deleteHousehold h-u1',
      'deleteHousehold h-u1b',
      'deleteUser u1',
    ])
    expect(report.householdsDeleted).toEqual(['h-u1', 'h-u1b', 'h-u2'])
    expect([...f.members.keys()]).toEqual(['h-demo', 'h-old', 'h-legacy'])
    for (const [, m] of f.members) expect(m.size).toBeGreaterThan(0) // no orphaned household
  })

  it.each([
    [
      'another member',
      (f: ReturnType<typeof fakeStore>) => f.join('h-u1b', 'legacy'),
      'has other members',
    ],
    [
      'the demo user as a member',
      (f: ReturnType<typeof fakeStore>) => f.join('h-u1b', 'demo'),
      'belongs to the demo user',
    ],
    [
      'the demo user’s default',
      (f: ReturnType<typeof fakeStore>) => f.defaults.set('demo', 'h-u1b'),
      'belongs to the demo user',
    ],
    [
      'a member of a previous run',
      (f: ReturnType<typeof fakeStore>) => f.join('h-u1b', 'old'),
      'has other members',
    ],
    [
      'the user only as a plain member',
      (f: ReturnType<typeof fakeStore>) => f.members.get('h-u1b')!.set('u1', 'member'),
      'is not owned by this user',
    ],
    [
      'another account defaulting to it',
      (f: ReturnType<typeof fakeStore>) => f.defaults.set('legacy', 'h-u1b'),
      "is another account's default household",
    ],
  ])(
    'keeps the user and ALL its households when the second has %s',
    async (_label, change, reason) => {
      const f = twoHouseholds()
      change(f)
      const p = await plan(f.store)
      expect(p.users.map((u) => u.id)).toEqual(['u2'])
      expect(p.refused).toEqual([{ email: run('fatima-1'), reason: `household h-u1b ${reason}` }])
      await applyCleanup(f.store, p, { apply: true })
      expect(f.calls).toEqual(['deleteHousehold h-u2', 'deleteUser u2']) // h-u1 (eligible) is kept too
      expect(f.users.has('u1')).toBe(true)
      expect(f.members.has('h-u1')).toBe(true)
      expect(f.members.has('h-u1b')).toBe(true)
    },
  )

  it('refuses a household with no members at all as unprovable', async () => {
    const f = seeded()
    const store: CleanupStore = {
      ...f.store,
      householdsOf: async (id) => (id === 'u1' ? ['h-u1', 'h-ghost'] : f.store.householdsOf(id)),
    }
    const p = await plan(store)
    expect(p.refused).toEqual([
      { email: run('fatima-1'), reason: 'household h-ghost has no members to prove whose it is' },
    ])
  })
})

describe('applyCleanup: changes between planning and applying', () => {
  it('refuses when a membership was ADDED: the user joined a new household of its own', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.join('h-extra', 'u1', 'owner') // eligible by every rule, but not in the plan
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'joined household h-extra since the plan was made',
    )
    expect(f.calls).toEqual([])
  })

  it('refuses when a planned membership was REMOVED, rather than go on with the rest', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.members.get('h-u1b')!.delete('u1') // h-u1b still exists, now without u1
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'left household h-u1b since the plan was made',
    )
    expect(f.calls).toEqual([])
    expect(f.members.has('h-u1')).toBe(true)
  })

  it('refuses when a planned household disappeared entirely', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.members.delete('h-u1b')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow('left household h-u1b')
    expect(f.calls).toEqual([])
  })

  it('refuses when a membership is removed mid-apply, after the first delete', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.hooks.onDelete = (call) => {
      if (call === 'deleteHousehold h-u1') f.members.get('h-u1b')!.delete('u1')
    }
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow('left household h-u1b')
    expect(f.calls).toEqual(['deleteHousehold h-u1'])
    expect(f.users.has('u1')).toBe(true)
  })

  it('refuses when a planned household’s default-household state changed', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.defaults.set('u1', null) // u1 no longer defaults to h-u1: allowed by the rules, not by the plan
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'different default household since the plan was made',
    )
    expect(f.calls).toEqual([])
  })

  it('refuses when a second household’s default users changed', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.defaults.set('u1', 'h-u1b') // still its own, but the default moved
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'different default household',
    )
    expect(f.calls).toEqual([])
  })

  it('refuses when ownership changed (owner to member) after the plan', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.members.get('h-u1')!.set('u1', 'member')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'household h-u1 is not owned by this user',
    )
    expect(f.calls).toEqual([])
  })

  it('refuses a tampered plan whose recorded state differs from the live one', async () => {
    const f = seeded()
    const p = await plan(f.store)
    p.users[0]!.state['h-u1']!.members = [{ userId: 'u1', role: 'member' }]
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'household h-u1 changed members, roles or default users',
    )
    expect(f.calls).toEqual([])
  })

  it('stops before any delete when a second household gained a member after the plan', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.join('h-u1b', 'legacy')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'household h-u1b has other members',
    )
    expect(f.calls).toEqual([])
  })

  it('stops between two households when the second changes mid-apply; the user is kept', async () => {
    const f = twoHouseholds()
    const p = await plan(f.store)
    f.hooks.onDelete = (call) => {
      if (call === 'deleteHousehold h-u1') f.join('h-u1b', 'legacy')
    }
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'household h-u1b has other members',
    )
    expect(f.calls).toEqual(['deleteHousehold h-u1'])
    expect(f.users.has('u1')).toBe(true) // still a member of h-u1b, so nothing is orphaned
    expect(f.members.get('h-u1b')!.has('u1')).toBe(true)
  })

  it('keeps the user if it joins a household after its households were deleted', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.hooks.onDelete = (call) => {
      if (call === 'deleteHousehold h-u1') f.join('h-late', 'u1', 'owner')
    }
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'still a member of 1 household(s)',
    )
    expect(f.calls).toEqual(['deleteHousehold h-u1'])
    expect(f.members.get('h-late')!.has('u1')).toBe(true) // not orphaned: user and membership stay
  })

  it('keeps the user if it gets a default household after its households were deleted', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.hooks.onDelete = (call) => {
      if (call === 'deleteHousehold h-u1') f.defaults.set('u1', 'h-demo')
    }
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'still has a default household',
    )
    expect(f.users.has('u1')).toBe(true)
  })

  it('stops when the demo user joined a household of the plan after it was made', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.defaults.set('demo', 'h-u1') // demo now defaults to it: protected, though not a member
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'household h-u1 belongs to the demo user',
    )
    expect(f.calls).toEqual([])
  })

  it('stops when the user’s email changed after the plan', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.users.set('u1', 'someone@example.com')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow('changed its email')
    expect(f.calls).toEqual([])
  })

  it('stops when the user no longer exists', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.users.delete('u1')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow('no longer exists')
    expect(f.calls).toEqual([])
  })

  it('stops when its default moved to a household it is not in', async () => {
    const f = seeded()
    const p = await plan(f.store)
    f.defaults.set('u1', 'h-u2')
    await expect(applyCleanup(f.store, p, { apply: true })).rejects.toThrow(
      'default household is not one it belongs to',
    )
    expect(f.calls).toEqual([])
  })
})

describe('cleanupRunUsers (the RLS suites’ afterAll)', () => {
  const clean = (f: ReturnType<typeof fakeStore>, userIds: string[], runId = RUN) =>
    cleanupRunUsers(f.store, { runId, demoEmail: 'demo@loop.test', userIds })

  it('removes only the named user of the run, household first', async () => {
    const f = seeded()
    const report = await clean(f, ['u1'])
    expect(f.calls).toEqual(['deleteHousehold h-u1', 'deleteUser u1'])
    expect(report).toEqual({
      applied: true,
      usersDeleted: [run('fatima-1')],
      householdsDeleted: ['h-u1'],
    })
    expect(f.users.has('u2')).toBe(true) // the same run's other suite user is left alone
  })

  it('does nothing for no users', async () => {
    const f = seeded()
    await clean(f, [])
    expect(f.calls).toEqual([])
  })

  it.each([
    ['a user of a previous run', ['old'], 'not an account of run'],
    ['a user from before run IDs', ['legacy'], 'not an account of run'],
    ['the demo user', ['demo'], 'not an account of run'],
    ['an unknown id', ['nobody'], 'not an account of run'],
    ['the same user twice', ['u1', 'u1'], 'named twice'],
  ])('refuses %s and deletes nothing', async (_label, ids, reason) => {
    const f = seeded()
    await expect(clean(f, ids)).rejects.toThrow(reason)
    expect(f.calls).toEqual([])
  })

  it('refuses a user whose household is shared, with the reason, and deletes nothing', async () => {
    const f = seeded()
    f.join('h-u1', 'u2')
    await expect(clean(f, ['u1', 'u2'])).rejects.toThrow('household h-u1 has other members')
    expect(f.calls).toEqual([])
  })

  it('refuses when the user is in a demo household', async () => {
    const f = seeded()
    f.join('h-demo', 'u1')
    await expect(clean(f, ['u1'])).rejects.toThrow('h-demo belongs to the demo user')
    expect(f.calls).toEqual([])
    expect(f.members.get('h-demo')!.size).toBe(2)
  })
})
