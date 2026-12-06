/**
 * Creates (or refreshes) the LOOP demo account and its household inventory.
 *
 *   npm run seed:demo
 *
 * Safe to re-run before every demo: the user is created once through the Auth
 * admin API, then the household's items and shopping list are replaced with
 * data whose dates are relative to *today*, so statuses always look right.
 *
 * Needs VITE_SUPABASE_URL and SUPABASE_SECRET_KEY (service role) in .env.local.
 * Never ship the secret key to the browser.
 */
import { createClient } from '@supabase/supabase-js'
import { addDays, format, subDays } from 'date-fns'

const url = process.env.VITE_SUPABASE_URL
const secret = process.env.SUPABASE_SECRET_KEY
const email = process.env.DEMO_EMAIL ?? 'demo@loop.test'
const password = process.env.DEMO_PASSWORD ?? 'loop-demo-2026'

if (!url || !secret) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SECRET_KEY (see .env.example).')
  process.exit(1)
}

const admin = createClient(url, secret, {
  auth: { autoRefreshToken: false, persistSession: false },
})

type DateType = 'use_by' | 'best_before' | 'expiry'
type Storage = 'fridge' | 'freezer' | 'pantry'

const today = new Date()
const day = (offset: number) => format(addDays(today, offset), 'yyyy-MM-dd')
const daysAgo = (n: number, hour = 18) => {
  const d = subDays(today, n)
  d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

async function findOrCreateUser(): Promise<string> {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw error
    const existing = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
    if (existing) {
      const { error: updErr } = await admin.auth.admin.updateUserById(existing.id, {
        password,
        email_confirm: true,
      })
      if (updErr) throw updErr
      return existing.id
    }
    if (data.users.length < 200) break
  }
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: 'Noor' },
  })
  if (error) throw error
  return data.user.id
}

// Active inventory: [name, category slug, qty, unit, storage, date type, day offset, price KWD, added days ago]
const active: [
  string,
  string,
  number,
  string,
  Storage,
  DateType | null,
  number | null,
  number | null,
  number,
][] = [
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
const history: [string, string, Storage, number, 'used' | 'discarded', number][] = [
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

const shopping: [string, string, boolean][] = [
  ['Milk', 'dairy', false],
  ['Bananas', 'fruit', false],
  ['Oats', 'grains', false],
  ['Greek yogurt', 'dairy', false],
  ['Lemons', 'fruit', true],
]

async function main() {
  const userId = await findOrCreateUser()

  const { data: profile, error: profileErr } = await admin
    .from('profiles')
    .select('default_household_id')
    .eq('id', userId)
    .single()
  if (profileErr) throw profileErr
  const householdId = profile.default_household_id as string

  const { data: cats, error: catErr } = await admin
    .from('categories')
    .select('id, slug')
    .is('household_id', null)
  if (catErr) throw catErr
  const cat = (slug: string) => {
    const c = cats.find((x) => x.slug === slug)
    if (!c) throw new Error(`Unknown category ${slug}`)
    return c.id as string
  }

  for (const table of ['items', 'shopping_list_items'] as const) {
    const { error } = await admin.from(table).delete().eq('household_id', householdId)
    if (error) throw error
  }

  const rows = [
    ...active.map(([name, slug, quantity, unit, storage, date_type, offset, price, added]) => ({
      household_id: householdId,
      created_by: userId,
      category_id: cat(slug),
      name,
      quantity,
      unit,
      storage,
      date_type,
      date: offset === null ? null : day(offset),
      purchase_price: price,
      status: 'active',
      added_at: daysAgo(added, 17),
    })),
    ...history.map(([name, slug, storage, price, status, ago]) => ({
      household_id: householdId,
      created_by: userId,
      category_id: cat(slug),
      name,
      quantity: 1,
      unit: 'piece',
      storage,
      date_type: 'best_before',
      date: day(-ago + (status === 'used' ? 2 : -1)),
      purchase_price: price,
      status,
      added_at: daysAgo(ago + 6, 17),
      status_changed_at: daysAgo(ago, 20),
    })),
  ]
  const { error: itemErr } = await admin.from('items').insert(rows)
  if (itemErr) throw itemErr

  const { error: shopErr } = await admin.from('shopping_list_items').insert(
    shopping.map(([name, slug, is_checked]) => ({
      household_id: householdId,
      created_by: userId,
      category_id: cat(slug),
      name,
      is_checked,
    })),
  )
  if (shopErr) throw shopErr

  console.log(`Demo account ready: ${email}`)
  console.log(
    `  ${active.length} active items, ${history.length} history items, ${shopping.length} shopping list items`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
