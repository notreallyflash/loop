import clsx from 'clsx'
import { useRef, useState, type FormEvent } from 'react'
import { Icon } from '@/components/icons/Icon'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Notice } from '@/components/ui/Notice'
import { PageHeader, SectionHeader } from '@/components/ui/PageHeader'
import { TextField } from '@/components/ui/TextField'
import { useActiveItems, useHousehold, type ItemWithUrgency } from '@/features/items/api'
import {
  ENTRY_NAME_MAX,
  useAddShoppingEntry,
  useClearCompleted,
  useRemoveShoppingEntry,
  useSetShoppingEntryChecked,
  useShoppingList,
  type ShoppingEntry,
} from './api'
import { shoppingErrorMessage } from './errors'
import { findInStock } from './stock'

const STORAGE_NAME = { fridge: 'fridge', freezer: 'freezer', pantry: 'pantry' } as const

/** WF-07 · Shopping list: buy what you need, not what you have. */
export function ShoppingListPage() {
  const list = useShoppingList()
  const active = useActiveItems()
  const household = useHousehold()
  const [error, setError] = useState<string>()

  // Hints need the inventory; if it fails to load, the list still works without them.
  const stock = (entry: ShoppingEntry) =>
    entry.is_checked || !active.data ? undefined : findInStock(entry.name, active.data)

  const entries = list.data ?? []
  const open = entries.filter((e) => !e.is_checked)
  const done = entries.filter((e) => e.is_checked)
  const inStock = open.flatMap((e) => (stock(e) ? [e.name] : []))

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <PageHeader title="Shopping list" description="Buy what you need, not what you have." />

      {inStock.length > 0 && <InStockCard names={inStock} />}

      <AddEntryForm householdId={household.data?.id} onError={setError} />

      {error && <Notice tone="error">{error}</Notice>}

      {/* A failed background refresh keeps the list that was already loaded. */}
      {list.isError && list.data && (
        <Notice
          tone="error"
          actions={
            <button
              type="button"
              onClick={() => list.refetch()}
              disabled={list.isFetching}
              className="font-bold underline underline-offset-2 disabled:opacity-60"
            >
              Try again
            </button>
          }
        >
          We couldn’t refresh your list. It may be out of date.
        </Notice>
      )}

      {list.isPending ? (
        <ListSkeleton />
      ) : !list.data ? (
        <EmptyState
          icon="basket"
          title="We couldn’t load your list"
          body="Check your connection and try again."
          action={
            <Button variant="secondary" onClick={() => list.refetch()} loading={list.isFetching}>
              Try again
            </Button>
          }
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon="basket"
          title="Your list is empty"
          body="Add what you need. LOOP shows you when you already have it at home."
        />
      ) : (
        <section className="flex flex-col gap-3" aria-labelledby="shopping-list-heading">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="shopping-list-heading" className="font-display text-h2 font-bold text-charcoal">
              Your list ({entries.length})
            </h2>
            {done.length > 0 && <ClearCompleted ids={done.map((e) => e.id)} onError={setError} />}
          </div>
          {/* Saved order: ticking an entry crosses it out where it is, never moves it. */}
          <ul className="flex flex-col gap-2">
            {entries.map((entry) => (
              <li key={entry.id}>
                <EntryRow entry={entry} inStock={stock(entry)} onError={setError} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function InStockCard({ names }: { names: string[] }) {
  return (
    <section
      aria-label="Check your inventory first"
      className="flex gap-3 rounded-(--radius-panel) bg-sage p-5"
    >
      <Icon name="basket" className="mt-0.5 shrink-0 text-forest" />
      <div className="flex flex-col gap-1">
        <SectionHeader title="Check your inventory first" />
        <p className="text-label text-charcoal">You already have {joinNames(names)}.</p>
        <p className="text-label font-semibold text-forest">
          {names.length} {names.length === 1 ? 'item' : 'items'} already in stock
        </p>
      </div>
    </section>
  )
}

function AddEntryForm({
  householdId,
  onError,
}: {
  householdId: string | undefined
  onError: (message: string | undefined) => void
}) {
  const add = useAddShoppingEntry()
  const [name, setName] = useState('')
  const [invalid, setInvalid] = useState<string>()
  // Set synchronously: a second click or Enter in the same instant, before React re-renders the
  // disabled button, must not add the entry twice.
  const submitting = useRef(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (submitting.current) return
    const trimmed = name.trim()
    if (!trimmed) return setInvalid('Enter what you need')
    if (trimmed.length > ENTRY_NAME_MAX) return setInvalid('That name is too long')
    if (!householdId) return
    submitting.current = true
    setInvalid(undefined)
    onError(undefined)
    try {
      await add.mutateAsync({ householdId, name: trimmed })
      setName('')
    } catch (err) {
      onError(shoppingErrorMessage(err, 'add'))
    } finally {
      submitting.current = false
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex items-start gap-2">
      <TextField
        label="Add to your list"
        placeholder="e.g. Lemons"
        value={name}
        onChange={(e) => {
          setName(e.target.value)
          if (invalid) setInvalid(undefined)
        }}
        error={invalid}
        autoComplete="off"
        className="flex-1"
      />
      {/* Offset by the label's height so the button lines up with the field. */}
      <Button type="submit" loading={add.isPending} disabled={!householdId} className="mt-[22px]">
        Add
      </Button>
    </form>
  )
}

function EntryRow({
  entry,
  inStock,
  onError,
}: {
  entry: ShoppingEntry
  inStock: ItemWithUrgency | undefined
  onError: (message: string | undefined) => void
}) {
  const setChecked = useSetShoppingEntryChecked(entry.id)
  const remove = useRemoveShoppingEntry(entry.id)

  const toggle = async (checked: boolean) => {
    onError(undefined)
    try {
      await setChecked.mutateAsync(checked)
    } catch (err) {
      onError(shoppingErrorMessage(err))
    }
  }

  const removeEntry = async () => {
    onError(undefined)
    try {
      await remove.mutateAsync()
    } catch (err) {
      onError(shoppingErrorMessage(err))
    }
  }

  const detail = inStock
    ? `Already in ${STORAGE_NAME[inStock.storage]}${sameName(inStock, entry) ? '' : `: ${inStock.name}`}`
    : entry.category?.name

  return (
    <div className="flex min-h-16 items-center gap-2 rounded-(--radius-card) bg-surface ps-4 pe-2 ring-1 ring-line ring-inset">
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3">
        <input
          type="checkbox"
          checked={entry.is_checked}
          onChange={(e) => toggle(e.target.checked)}
          className="size-5 shrink-0 cursor-pointer accent-forest"
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span
            className={clsx(
              'truncate text-item font-bold',
              entry.is_checked ? 'text-muted line-through' : 'text-charcoal',
            )}
          >
            {entry.name}
          </span>
          {detail && <span className="truncate text-xs text-muted">{detail}</span>}
        </span>
      </label>
      {inStock && (
        <span className="inline-flex h-[26px] shrink-0 items-center rounded-full bg-success px-3 text-2xs font-semibold whitespace-nowrap text-success-ink">
          In stock
        </span>
      )}
      <button
        type="button"
        onClick={removeEntry}
        disabled={remove.isPending}
        aria-label={`Remove ${entry.name}`}
        className="shrink-0 rounded-full px-3 py-2 text-xs font-bold text-forest hover:bg-sage disabled:opacity-60"
      >
        Remove
      </button>
    </div>
  )
}

/** Clears the ticked entries shown right now: exactly these, even if more are ticked meanwhile. */
function ClearCompleted({
  ids,
  onError,
}: {
  ids: string[]
  onError: (message: string | undefined) => void
}) {
  const clear = useClearCompleted()
  return (
    <button
      type="button"
      onClick={async () => {
        onError(undefined)
        const { failed } = await clear(ids)
        if (failed.length > 0) onError(shoppingErrorMessage(failed[0]!.error))
      }}
      className="shrink-0 text-label font-bold text-forest underline-offset-2 hover:underline"
    >
      Clear completed ({ids.length})
    </button>
  )
}

function ListSkeleton() {
  return (
    <ul className="flex flex-col gap-2" aria-busy aria-label="Loading your list">
      {Array.from({ length: 4 }, (_, i) => (
        <li
          key={i}
          aria-hidden
          className="flex min-h-16 animate-pulse items-center gap-3 rounded-(--radius-card) bg-surface px-4 ring-1 ring-line ring-inset"
        >
          <span className="size-5 rounded bg-sage/70" />
          <span className="h-3.5 w-1/3 rounded bg-sage/70" />
        </li>
      ))}
    </ul>
  )
}

const sameName = (item: ItemWithUrgency, entry: ShoppingEntry) =>
  item.name.trim().toLowerCase() === entry.name.trim().toLowerCase()

/** "Oats", "Oats and Greek yogurt", "Oats, Milk and Greek yogurt". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
