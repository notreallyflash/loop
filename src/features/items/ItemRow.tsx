import clsx from 'clsx'
import { Link, useLocation } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { describeDate } from '@/lib/expiry'
import { formatAddedAgo, formatQuantity } from '@/lib/format'
import type { ItemWithUrgency } from './api'
import { CategoryIcon } from './CategoryIcon'
import { useLocalToday } from './useLocalToday'

const STORAGE_LABEL = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry' } as const

type ItemRowProps = {
  item: ItemWithUrgency
  /** `full` = Inventory (UI-02); `compact` = Today's "Check first" list (UI-01). */
  variant?: 'full' | 'compact'
  /** Makes the labelled date stand out over the other details (Reminders, `full` only). */
  emphasizeDate?: boolean
}

/**
 * Item card: white with a hairline on Inventory, sage on Today's "Check first"
 * (approved surface direction D1). Figma put the expiry wording in coloured text, which fails
 * contrast; urgency is a filled StatusBadge instead, and the labelled date is
 * spelled out (keeping Use-by / Best-before / Expiry distinct).
 */
export function ItemRow({ item, variant = 'full', emphasizeDate = false }: ItemRowProps) {
  const location = useLocation()
  // Same local day as the badge's urgency (useActiveItems), so the two always agree.
  const today = useLocalToday()
  const dateText = describeDate(item.date_type, item.date, today)
  const meta = [
    item.category?.name,
    STORAGE_LABEL[item.storage],
    formatQuantity(item.quantity, item.unit),
  ].filter(Boolean)

  return (
    <Link
      to={`/items/${item.id}`}
      // Lets the details screen return to Today or to the same filtered Inventory.
      state={{ from: location.pathname + location.search }}
      className={clsx(
        'group items-center rounded-(--radius-card) px-4 transition-colors',
        // Inset ring = 1px hairline without changing the card's size.
        variant === 'full'
          ? // Phones: status and "Added" get their own line under the text, so the text keeps
            // the card's width. From `sm` the status is a column beside the text again.
            'grid min-h-[76px] grid-cols-[2rem_minmax(0,1fr)_auto] gap-x-3 gap-y-2 bg-surface py-3 ring-1 ring-line ring-inset hover:bg-canvas sm:grid-cols-[2rem_minmax(0,1fr)_auto_auto]'
          : 'flex min-h-17 gap-3 bg-sage py-3 hover:bg-sage/70',
      )}
    >
      {/* Grid placement classes only affect the `full` grid; the compact flex row ignores them. */}
      <span className="row-span-2 grid size-8 shrink-0 place-items-center sm:row-span-1">
        <CategoryIcon icon={item.category?.icon} />
      </span>

      <span className="col-start-2 row-start-1 flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={clsx(
            'truncate font-bold text-charcoal',
            variant === 'full' ? 'text-item' : 'text-label',
          )}
        >
          {item.name}
        </span>
        {variant === 'full' && (
          // Wraps between parts, never inside one. Each part carries a leading
          // separator; the row is shifted back by its width and clipped, so a
          // separator that lands at the start of a line is hidden (no dangling "·").
          <span
            className={clsx(
              'overflow-hidden tabular-nums',
              emphasizeDate ? 'text-xs text-muted' : 'text-label text-charcoal',
            )}
          >
            <span className="-ms-2 flex flex-wrap">
              {meta.map((part) => (
                <span key={part} className="whitespace-nowrap">
                  <span aria-hidden className="inline-block w-2 text-center">
                    ·
                  </span>
                  {part}
                </span>
              ))}
            </span>
          </span>
        )}
        <span
          className={clsx(
            'line-clamp-2 tabular-nums',
            emphasizeDate ? 'text-label font-semibold text-charcoal' : 'text-xs text-muted',
          )}
        >
          {dateText}
        </span>
      </span>

      <span
        className={clsx(
          'flex shrink-0 gap-1',
          variant === 'full'
            ? 'col-start-2 row-start-2 flex-wrap items-center gap-x-3 sm:col-start-3 sm:row-start-1 sm:flex-col sm:flex-nowrap sm:items-end'
            : 'flex-col items-end',
        )}
      >
        <StatusBadge urgency={item.urgency} />
        {variant === 'full' && (
          <span className="text-2xs text-muted tabular-nums">{formatAddedAgo(item.added_at)}</span>
        )}
      </span>

      {variant === 'full' && (
        <Icon
          name="chevron-down"
          size={18}
          className="col-start-3 row-span-2 row-start-1 -me-1 shrink-0 -rotate-90 text-muted sm:col-start-4 sm:row-span-1 rtl:rotate-90"
        />
      )}
    </Link>
  )
}

export function ItemRowSkeleton() {
  return (
    <div
      aria-hidden
      className="flex min-h-[76px] animate-pulse items-center gap-3 rounded-(--radius-card) bg-surface px-4 py-3 ring-1 ring-line ring-inset"
    >
      <span className="size-7 rounded-full bg-sage/70" />
      <span className="flex flex-1 flex-col gap-2">
        <span className="h-3.5 w-1/3 rounded bg-sage/70" />
        <span className="h-3 w-1/2 rounded bg-sage/50" />
      </span>
      <span className="h-[26px] w-20 rounded-full bg-sage/70" />
    </div>
  )
}
