/**
 * The in-memory SeedStore shared by the seed tests: auth users with passwords, profiles,
 * households and memberships (createUser runs the sign-up trigger), categories, full item rows
 * and shopping entries. Every write is recorded in `writes`; `hooks` inject failures and
 * changes between reads (a run's plan reads come first, its apply-time recheck second).
 * `untouched()` captures everything except shopping entries, to prove it never changes.
 */
import type { ItemRow, SeedStore, SeedTarget, ShoppingRow } from '../../scripts/seed-core.ts'

export const SECRET = 'sb_secret_local-test-key-123'
export const TODAY = new Date(2026, 11, 9, 12)
export const TARGET: SeedTarget = {
  url: 'http://127.0.0.1:55321',
  secretKey: SECRET,
  email: 'demo@loop.test',
  password: 'loop-demo-2026',
}
export const CATEGORIES = [
  'vegetables',
  'fruit',
  'dairy',
  'meat',
  'seafood',
  'bakery',
  'grains',
  'canned',
  'frozen',
  'snacks',
  'drinks',
  'condiments',
  'other',
].map((slug) => ({ id: `c-${slug}`, slug }))

type Row<T> = T & { id: string }

/** Removes the rows with these ids in this household; returns how many were removed. */
function removeRows(rows: Row<{ household_id?: string }>[], h: string, ids: string[]): number {
  const keep = rows.filter((r) => !(r.household_id === h && ids.includes(r.id)))
  const removed = rows.length - keep.length
  rows.splice(0, rows.length, ...keep)
  return removed
}

export function fakeStore() {
  let next = 0
  const id = (p: string) => `${p}${++next}`
  const users = new Map<string, string>()
  const passwords = new Map<string, string>()
  const displayNames = new Map<string, string>()
  const defaults = new Map<string, string | null>()
  const households = new Map<string, string>()
  const members = new Map<string, Map<string, string>>()
  const categories = CATEGORIES.map((c) => ({ ...c }))
  const items: Row<Partial<ItemRow>>[] = []
  const shopping: Row<Partial<ShoppingRow>>[] = []
  const writes: string[] = []
  const reads = { items: 0, shopping: 0 }
  const hooks: {
    /** Runs before the n-th (1-based) items() / shopping() read, e.g. between plan and apply. */
    beforeItemsRead?: (n: number) => void
    beforeShoppingRead?: (n: number) => void
    afterInsertItems?: () => void
    afterInsertShopping?: () => void
    insertItems?: (rows: ItemRow[]) => Row<ItemRow>[]
    insertShopping?: (rows: ShoppingRow[]) => Row<ShoppingRow>[]
    deleteItems?: (ids: string[]) => number | undefined
    /** Return a number to report that many deleted while deleting only that many. */
    deleteShopping?: (ids: string[]) => number | undefined
  } = {}

  const signUp = (userId: string, email: string, name = 'Noor', password = 'loop-demo-2026') => {
    users.set(userId, email)
    passwords.set(userId, password)
    displayNames.set(userId, name)
    const h = `h-${userId}`
    households.set(h, `${name}'s home`)
    members.set(h, new Map([[userId, 'owner']]))
    defaults.set(userId, h)
    return h
  }

  const store: SeedStore = {
    async listUsers() {
      return [...users].map(([uid, email]) => ({ id: uid, email }))
    },
    async createUser(email, password, displayName) {
      writes.push(`createUser ${email}`)
      const uid = id('u')
      signUp(uid, email, displayName, password)
      return uid
    },
    async setPassword(userId, password) {
      writes.push(`setPassword ${userId}`)
      passwords.set(userId, password)
    },
    async defaultHouseholdOf(userId) {
      return defaults.get(userId) ?? null
    },
    async household(h) {
      return households.has(h) ? { id: h, name: households.get(h)! } : null
    },
    async membersOf(h) {
      return [...(members.get(h) ?? [])].map(([userId, role]) => ({ userId, role }))
    },
    async predefinedCategories() {
      return categories.map((c) => ({ ...c }))
    },
    async items(h) {
      hooks.beforeItemsRead?.(++reads.items)
      return items.filter((r) => r.household_id === h).map((r) => ({ id: r.id, status: r.status! }))
    },
    async shopping(h) {
      hooks.beforeShoppingRead?.(++reads.shopping)
      return shopping
        .filter((r) => r.household_id === h)
        .map((r) => ({
          id: r.id,
          name: r.name!,
          is_checked: r.is_checked!,
          category_id: r.category_id ?? null,
        }))
    },
    async insertItems(rows) {
      writes.push(`insertItems ${rows.length}`)
      const stored = hooks.insertItems?.(rows) ?? rows.map((r) => ({ ...r, id: id('i') }))
      items.push(...stored)
      hooks.afterInsertItems?.()
      return stored
    },
    async insertShopping(rows) {
      writes.push(`insertShopping ${rows.length}`)
      const stored = hooks.insertShopping?.(rows) ?? rows.map((r) => ({ ...r, id: id('s') }))
      shopping.push(...stored)
      hooks.afterInsertShopping?.()
      return stored
    },
    async deleteItems(h, ids) {
      writes.push(`deleteItems ${ids.length}`)
      const forced = hooks.deleteItems?.(ids)
      if (forced !== undefined) return forced
      return removeRows(items, h, ids)
    },
    async deleteShopping(h, ids) {
      writes.push(`deleteShopping ${ids.length}`)
      const limit = hooks.deleteShopping?.(ids)
      return removeRows(shopping, h, limit === undefined ? ids : ids.slice(0, limit))
    },
  }

  /** A deep copy of everything except shopping entries: account, profile, households, items. */
  const untouched = () =>
    JSON.stringify({
      users: [...users],
      passwords: [...passwords],
      displayNames: [...displayNames],
      defaults: [...defaults],
      households: [...households],
      members: [...members].map(([h, m]) => [h, [...m]]),
      categories,
      items,
    })

  return {
    store,
    users,
    passwords,
    defaults,
    households,
    members,
    categories,
    items,
    shopping,
    writes,
    hooks,
    signUp,
    untouched,
  }
}
export type FakeSeed = ReturnType<typeof fakeStore>

/** A full item row as the database holds it, for byte-for-byte comparisons. */
function fullItem(id: string, household: string, name: string, status: string): Row<ItemRow> {
  return {
    id,
    household_id: household,
    created_by: household.slice(2),
    category_id: 'c-vegetables',
    name,
    quantity: 1.5,
    unit: 'bag',
    storage: 'fridge',
    date_type: 'best_before',
    date: '2026-12-08',
    purchase_price: 0.45,
    status,
    added_at: '2026-12-06T14:00:00.000Z',
    status_changed_at: status === 'active' ? null : '2026-12-07T17:00:00.000Z',
  }
}

/**
 * The demo user with an old inventory and the OLD shopping list (as in the local database),
 * plus another user's household whose rows must never change.
 */
export function seeded() {
  const f = fakeStore()
  const h = f.signUp('demo', 'demo@loop.test')
  f.items.push(
    fullItem('old-Spinach', h, 'Spinach', 'active'),
    fullItem('old-Milk', h, 'Milk', 'used'),
    fullItem('old-Labneh', h, 'Labneh', 'discarded'),
  )
  for (const [name, slug, checked] of [
    ['Milk', 'dairy', false],
    ['Bananas', 'fruit', false],
    ['Greek yogurt', 'dairy', false],
    ['Oats', 'grains', false],
    ['Lemons', 'fruit', true],
  ] as const)
    f.shopping.push({
      id: `old-${name}`,
      household_id: h,
      created_by: 'demo',
      category_id: `c-${slug}`,
      name,
      is_checked: checked,
    })
  const other = f.signUp('u-other', 'someone@loop.test', 'Other', 'other-password')
  f.items.push(fullItem('other-item', other, 'Theirs', 'active'))
  f.shopping.push({
    id: 'other-entry',
    household_id: other,
    created_by: 'u-other',
    category_id: 'c-other',
    name: 'Theirs',
    is_checked: false,
  })
  return f
}

export const demoHousehold = (f: FakeSeed) => ({
  items: f.items.filter((r) => r.household_id === 'h-demo'),
  shopping: f.shopping.filter((r) => r.household_id === 'h-demo'),
})
