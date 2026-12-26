import { useSearchParams } from 'react-router'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { EmptyState } from '@/components/ui/EmptyState'
import { InlineSelect } from '@/components/ui/InlineSelect'
import { PageHeader } from '@/components/ui/PageHeader'
import { RefreshNotice } from '@/components/ui/RefreshNotice'
import { SearchField } from '@/components/ui/SearchField'
import { useActiveItems } from '@/features/items/api'
import { ItemRow, ItemRowSkeleton } from '@/features/items/ItemRow'
import {
  filterAndSortItems,
  parseSort,
  parseStorage,
  SORT_OPTIONS,
  STORAGE_FILTERS,
  type InventoryQuery,
} from './filter'

/** UI-02 · Inventory. Filter state lives in the URL so it survives reloads and back/forward. */
export function InventoryPage() {
  const items = useActiveItems()
  const [params, setParams] = useSearchParams()

  const query: InventoryQuery = {
    search: params.get('q') ?? '',
    storage: parseStorage(params.get('storage')),
    sort: parseSort(params.get('sort')),
  }

  const update = (patch: Partial<InventoryQuery>) => {
    const next = { ...query, ...patch }
    const p = new URLSearchParams()
    if (next.search) p.set('q', next.search)
    if (next.storage !== 'all') p.set('storage', next.storage)
    if (next.sort !== 'added') p.set('sort', next.sort)
    // Typing replaces history; filter and sort changes are navigable steps.
    setParams(p, { replace: 'search' in patch })
  }

  const visible = items.data ? filterAndSortItems(items.data, query) : []
  const isFiltered = query.search.trim() !== '' || query.storage !== 'all'
  const total = items.data?.length ?? 0

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Your inventory" description="Everything you have, in one place." />

      {/* Desktop: search and storage filters read as one toolbar. */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-3">
        <SearchField
          label="Search items"
          placeholder="Search items…"
          value={query.search}
          onChange={(e) => update({ search: e.target.value })}
          className="lg:max-w-md lg:flex-1"
        />
        <div role="group" aria-label="Storage" className="flex flex-wrap gap-2 lg:shrink-0">
          {STORAGE_FILTERS.map((f) => (
            <Chip
              key={f.value}
              selected={query.storage === f.value}
              onClick={() => update({ storage: f.value })}
            >
              {f.label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-bold text-charcoal tabular-nums" aria-live="polite">
          {items.isPending
            ? 'Loading items…'
            : items.data && countLabel(visible.length, isFiltered, total)}
        </p>
        <InlineSelect
          label="Sort items by"
          value={query.sort}
          options={SORT_OPTIONS}
          onChange={(sort) => update({ sort })}
        />
      </div>

      {items.isError && items.data && (
        <RefreshNotice onRetry={() => items.refetch()} retrying={items.isFetching}>
          We couldn’t refresh your inventory. It may be out of date.
        </RefreshNotice>
      )}

      {items.isPending ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-busy>
          {Array.from({ length: 6 }, (_, i) => (
            <ItemRowSkeleton key={i} />
          ))}
        </div>
      ) : !items.data ? (
        <EmptyState
          icon="package"
          title="We couldn’t load your inventory"
          body="Check your connection and try again."
          action={
            <Button variant="secondary" onClick={() => items.refetch()} loading={items.isFetching}>
              Try again
            </Button>
          }
        />
      ) : total === 0 ? (
        <EmptyState
          icon="inventory"
          title="Your inventory is empty"
          body="Add the things in your fridge, freezer and pantry to see what needs using first."
          action={<ButtonLink to="/add">Add an item</ButtonLink>}
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon="search"
          title="No items match"
          body={
            query.search.trim()
              ? `Nothing matches “${query.search.trim()}”${query.storage !== 'all' ? ` in the ${query.storage}` : ''}.`
              : `Nothing is stored in the ${query.storage} right now.`
          }
          action={
            <Button variant="secondary" onClick={() => setParams(new URLSearchParams())}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visible.map((item) => (
            <li key={item.id}>
              <ItemRow item={item} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function countLabel(shown: number, filtered: boolean, total: number): string {
  const noun = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`
  return filtered ? `${noun(shown)} of ${total}` : noun(shown)
}
