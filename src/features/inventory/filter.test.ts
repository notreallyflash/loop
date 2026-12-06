import { describe, expect, it } from 'vitest'
import type { ItemWithUrgency } from '@/features/items/api'
import type { Urgency } from '@/lib/expiry'
import { DEFAULT_QUERY, filterAndSortItems, parseSort, parseStorage } from './filter'

let seq = 0
function item(
  name: string,
  opts: {
    storage?: 'fridge' | 'freezer' | 'pantry'
    category?: string
    urgency?: Urgency
    date?: string | null
    added?: string
  } = {},
): ItemWithUrgency {
  seq += 1
  return {
    id: `id-${seq}`,
    household_id: 'h1',
    category_id: null,
    category: opts.category ? { id: 'c', slug: 'x', name: opts.category, icon: 'leaf' } : null,
    name,
    quantity: 1,
    unit: 'piece',
    storage: opts.storage ?? 'fridge',
    date_type: opts.date ? 'best_before' : null,
    date: opts.date ?? null,
    purchase_price: null,
    notes: null,
    status: 'active',
    status_changed_at: null,
    added_at: opts.added ?? '2026-11-01T10:00:00Z',
    updated_at: '2026-11-01T10:00:00Z',
    created_by: null,
    urgency: opts.urgency ?? (opts.date ? 'later' : 'none'),
  }
}

const items = [
  item('Spinach', {
    category: 'Vegetables',
    urgency: 'today',
    date: '2026-11-14',
    added: '2026-11-12T10:00:00Z',
  }),
  item('Greek yogurt', {
    category: 'Dairy',
    urgency: 'soon',
    date: '2026-11-16',
    added: '2026-11-11T10:00:00Z',
  }),
  item('Chicken breast', {
    storage: 'freezer',
    category: 'Meat',
    urgency: 'later',
    date: '2026-11-19',
    added: '2026-11-09T10:00:00Z',
  }),
  item('Basmati rice', {
    storage: 'pantry',
    category: 'Grains',
    urgency: 'later',
    date: '2027-08-01',
    added: '2026-11-13T10:00:00Z',
  }),
  item('Oats', { storage: 'pantry', category: 'Grains', added: '2026-11-04T10:00:00Z' }),
  item('Hummus', {
    category: 'Condiments',
    urgency: 'passed',
    date: '2026-11-13',
    added: '2026-11-08T10:00:00Z',
  }),
  item('Crème fraîche', { category: 'Dairy', urgency: 'later', date: '2026-11-25' }),
]

const names = (list: ItemWithUrgency[]) => list.map((i) => i.name)

describe('filterAndSortItems', () => {
  it('defaults to most recently added first', () => {
    expect(names(filterAndSortItems(items, DEFAULT_QUERY)).slice(0, 3)).toEqual([
      'Basmati rice',
      'Spinach',
      'Greek yogurt',
    ])
  })

  it('filters by storage', () => {
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, storage: 'pantry' }))).toEqual([
      'Basmati rice',
      'Oats',
    ])
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, storage: 'freezer' }))).toEqual([
      'Chicken breast',
    ])
  })

  it('searches names and categories, case- and accent-insensitively', () => {
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, search: '  YOG ' }))).toEqual([
      'Greek yogurt',
    ])
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, search: 'grains' }))).toEqual([
      'Basmati rice',
      'Oats',
    ])
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, search: 'creme' }))).toEqual([
      'Crème fraîche',
    ])
  })

  it('requires every search word to match', () => {
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, search: 'dairy yog' }))).toEqual([
      'Greek yogurt',
    ])
  })

  it('combines search and storage filters', () => {
    expect(
      filterAndSortItems(items, { ...DEFAULT_QUERY, search: 'rice', storage: 'fridge' }),
    ).toEqual([])
  })

  it('sorts by expiry: most urgent first, undated last', () => {
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, sort: 'expiry' }))).toEqual([
      'Hummus',
      'Spinach',
      'Greek yogurt',
      'Chicken breast',
      'Crème fraîche',
      'Basmati rice',
      'Oats',
    ])
  })

  it('sorts by name, ignoring case and accents', () => {
    expect(names(filterAndSortItems(items, { ...DEFAULT_QUERY, sort: 'name' }))).toEqual([
      'Basmati rice',
      'Chicken breast',
      'Crème fraîche',
      'Greek yogurt',
      'Hummus',
      'Oats',
      'Spinach',
    ])
  })

  it('does not mutate the input', () => {
    const before = names(items)
    filterAndSortItems(items, { ...DEFAULT_QUERY, sort: 'name' })
    expect(names(items)).toEqual(before)
  })
})

describe('URL param parsing', () => {
  it('falls back to defaults for unknown values', () => {
    expect(parseStorage('garage')).toBe('all')
    expect(parseStorage(null)).toBe('all')
    expect(parseStorage('freezer')).toBe('freezer')
    expect(parseSort('price')).toBe('added')
    expect(parseSort('expiry')).toBe('expiry')
  })
})
