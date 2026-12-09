/**
 * The demo household's data, in one place: the seed script writes it, and unit and E2E tests
 * read it, so they cannot drift apart. Plain data only: no database client, no reads of the
 * environment (demoCredentials takes it as an argument), nothing that runs on import. Dates are day offsets from the day the seed runs.
 *
 * Changing anything here changes the demo: run the unit tests (they check the totals and the
 * shopping-list story below), then `npm run seed:demo -- --apply`.
 */

/** The demo account. DEMO_EMAIL / DEMO_PASSWORD in the environment override it. */
export const DEMO_ACCOUNT = {
  email: 'demo@loop.test',
  password: 'loop-demo-2026',
  displayName: 'Noor',
} as const

/** The demo sign-in for this environment: an unset or blank variable means the default. */
export function demoCredentials(env: Record<string, string | undefined>): {
  email: string
  password: string
} {
  return {
    email: env.DEMO_EMAIL || DEMO_ACCOUNT.email,
    password: env.DEMO_PASSWORD || DEMO_ACCOUNT.password,
  }
}

export type DateType = 'use_by' | 'best_before' | 'expiry'
export type Storage = 'fridge' | 'freezer' | 'pantry'

export type ActiveItem = readonly [
  name: string,
  category: string,
  quantity: number,
  unit: string,
  storage: Storage,
  dateType: DateType | null,
  /** Days from today to the labelled date; null for no date. */
  dayOffset: number | null,
  priceKwd: number | null,
  addedDaysAgo: number,
]

export type HistoryItem = readonly [
  name: string,
  category: string,
  storage: Storage,
  priceKwd: number,
  outcome: 'used' | 'discarded',
  daysAgo: number,
]

export type ShoppingEntry = readonly [name: string, category: string, isChecked: boolean]

// Active inventory: [name, category slug, qty, unit, storage, date type, day offset, price KWD, added days ago]
export const DEMO_ACTIVE: readonly ActiveItem[] = [
  ['Spinach', 'vegetables', 1, 'bag', 'fridge', 'best_before', 0, 0.45, 2],
  ['Laban', 'dairy', 1, 'bottle', 'fridge', 'use_by', 1, 0.3, 3],
  ['Arabic bread', 'bakery', 1, 'pack', 'pantry', 'best_before', 1, 0.15, 1],
  ['Greek yogurt', 'dairy', 2, 'cup', 'fridge', 'use_by', 2, 0.65, 3],
  ['Bananas', 'fruit', 1, 'kg', 'pantry', 'best_before', 2, 0.45, 2],
  ['Halloumi', 'dairy', 1, 'pack', 'fridge', 'use_by', 3, 1.1, 4],
  ['Cucumbers', 'vegetables', 6, 'piece', 'fridge', 'best_before', 3, 0.35, 2],
  ['Hummus', 'condiments', 1, 'tub', 'fridge', 'use_by', -1, 0.55, 6],
  ['Tomatoes', 'vegetables', 1, 'kg', 'fridge', 'best_before', 4, 0.4, 2],
  ['Chicken breast', 'meat', 500, 'g', 'freezer', 'expiry', 5, 1.75, 5],
  ['Milk', 'dairy', 1, 'L', 'fridge', 'expiry', 6, 0.4, 1],
  ['Eggs', 'dairy', 30, 'piece', 'fridge', 'best_before', 10, 1.5, 4],
  ['Medjool dates', 'fruit', 1, 'box', 'pantry', 'best_before', 60, 2.0, 9],
  ['Frozen berries', 'frozen', 1, 'pack', 'freezer', 'best_before', 120, 1.25, 12],
  ['Tahini', 'condiments', 1, 'jar', 'pantry', 'best_before', 180, 0.95, 20],
  ['Basmati rice', 'grains', 5, 'kg', 'pantry', 'best_before', 240, 2.95, 7],
  ['Chickpeas', 'canned', 2, 'can', 'pantry', 'best_before', 400, 0.36, 15],
  ['Oats', 'grains', 1, 'pack', 'pantry', null, null, 0.85, 10],
]

// History for Insights: items used or discarded over the past ~4 months.
// Waste trends down month by month so the demo tells a believable story.
export const DEMO_HISTORY: readonly HistoryItem[] = [
  // [name, category, storage, price, outcome, days ago]
  ['Strawberries', 'fruit', 'fridge', 0.95, 'discarded', 118],
  ['Coriander', 'vegetables', 'fridge', 0.1, 'discarded', 112],
  ['Labneh', 'dairy', 'fridge', 0.85, 'discarded', 104],
  ['Lettuce', 'vegetables', 'fridge', 0.3, 'discarded', 99],
  ['Milk', 'dairy', 'fridge', 0.4, 'used', 115],
  ['Eggs', 'dairy', 'fridge', 1.5, 'used', 108],
  ['Chicken thighs', 'meat', 'freezer', 1.6, 'used', 101],
  ['Arabic bread', 'bakery', 'pantry', 0.15, 'used', 96],
  ['Parsley', 'vegetables', 'fridge', 0.1, 'discarded', 84],
  ['Cream', 'dairy', 'fridge', 0.55, 'discarded', 77],
  ['Spinach', 'vegetables', 'fridge', 0.45, 'discarded', 70],
  ['Greek yogurt', 'dairy', 'fridge', 0.65, 'used', 88],
  ['Tomatoes', 'vegetables', 'fridge', 0.4, 'used', 82],
  ['Halloumi', 'dairy', 'fridge', 1.1, 'used', 75],
  ['Hammour fillet', 'seafood', 'freezer', 3.2, 'used', 72],
  ['Laban', 'dairy', 'fridge', 0.3, 'used', 68],
  ['Bananas', 'fruit', 'pantry', 0.45, 'discarded', 55],
  ['Mint', 'vegetables', 'fridge', 0.1, 'discarded', 44],
  ['Cucumbers', 'vegetables', 'fridge', 0.35, 'used', 58],
  ['Milk', 'dairy', 'fridge', 0.4, 'used', 54],
  ['Hummus', 'condiments', 'fridge', 0.55, 'used', 50],
  ['Chicken breast', 'meat', 'freezer', 1.75, 'used', 47],
  ['Spinach', 'vegetables', 'fridge', 0.45, 'used', 41],
  ['Eggs', 'dairy', 'fridge', 1.5, 'used', 38],
  ['Coriander', 'vegetables', 'fridge', 0.1, 'discarded', 21],
  ['Greek yogurt', 'dairy', 'fridge', 0.65, 'used', 29],
  ['Arabic bread', 'bakery', 'pantry', 0.15, 'used', 26],
  ['Tomatoes', 'vegetables', 'fridge', 0.4, 'used', 24],
  ['Labneh', 'dairy', 'fridge', 0.85, 'used', 19],
  ['Strawberries', 'fruit', 'fridge', 0.95, 'used', 15],
  ['Milk', 'dairy', 'fridge', 0.4, 'used', 12],
  ['Halloumi', 'dairy', 'fridge', 1.1, 'used', 9],
  ['Lettuce', 'vegetables', 'fridge', 0.3, 'used', 6],
  ['Laban', 'dairy', 'fridge', 0.3, 'used', 4],
  ['Chicken thighs', 'meat', 'freezer', 1.6, 'used', 2],
]

export const DEMO_SHOPPING: readonly ShoppingEntry[] = [
  ['Lettuce', 'vegetables', false],
  ['Chicken thighs', 'meat', false],
  ['Oats', 'grains', false],
  ['Greek yogurt', 'dairy', false],
  ['Lemons', 'fruit', true],
]

/**
 * What the shopping list shows for this data: the open entries already in the inventory (the
 * "Check your inventory first" card), and those genuinely missing. Checked against the matcher by
 * unit tests and used by the E2E tests.
 */
export const DEMO_SHOPPING_STORY = {
  inStock: ['Oats', 'Greek yogurt'],
  missing: ['Lettuce', 'Chicken thighs'],
  completed: ['Lemons'],
} as const
