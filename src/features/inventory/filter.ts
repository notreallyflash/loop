import { URGENCY_RANK } from '@/lib/expiry'
import type { ItemWithUrgency } from '@/features/items/api'

export type StorageFilter = 'all' | 'fridge' | 'freezer' | 'pantry'
export type SortKey = 'added' | 'expiry' | 'name'

export const STORAGE_FILTERS: { value: StorageFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'fridge', label: 'Fridge' },
  { value: 'freezer', label: 'Freezer' },
  { value: 'pantry', label: 'Pantry' },
]

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'added', label: 'Recently added' },
  // Value stays 'expiry' (it is in shared URLs); the label covers Use-by, Best-before and Expiry.
  { value: 'expiry', label: 'Labelled date' },
  { value: 'name', label: 'Name (A–Z)' },
]

export type InventoryQuery = { search: string; storage: StorageFilter; sort: SortKey }

export const DEFAULT_QUERY: InventoryQuery = { search: '', storage: 'all', sort: 'added' }

export function parseStorage(value: string | null): StorageFilter {
  return STORAGE_FILTERS.some((f) => f.value === value) ? (value as StorageFilter) : 'all'
}

export function parseSort(value: string | null): SortKey {
  return SORT_OPTIONS.some((o) => o.value === value) ? (value as SortKey) : 'added'
}

/** Lower-case and strip accents so "creme" finds "Crème fraîche". */
function normalise(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

const byName = new Intl.Collator('en', { sensitivity: 'base', numeric: true })

const comparators: Record<SortKey, (a: ItemWithUrgency, b: ItemWithUrgency) => number> = {
  added: (a, b) => b.added_at.localeCompare(a.added_at),
  // Most urgent first; within a tier, soonest date first; undated items last.
  expiry: (a, b) =>
    URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
    (a.date ?? '9999').localeCompare(b.date ?? '9999'),
  name: (a, b) => byName.compare(a.name, b.name),
}

export function filterAndSortItems(
  items: ItemWithUrgency[],
  { search, storage, sort }: InventoryQuery,
): ItemWithUrgency[] {
  const terms = normalise(search).split(/\s+/).filter(Boolean)

  return items
    .filter((item) => storage === 'all' || item.storage === storage)
    .filter((item) => {
      if (terms.length === 0) return true
      const haystack = normalise(`${item.name} ${item.category?.name ?? ''}`)
      return terms.every((term) => haystack.includes(term))
    })
    .sort((a, b) => comparators[sort](a, b) || byName.compare(a.name, b.name))
}
