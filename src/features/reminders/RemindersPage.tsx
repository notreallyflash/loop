import { Link } from 'react-router'
import { Button, ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Notice } from '@/components/ui/Notice'
import { PageHeader } from '@/components/ui/PageHeader'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { useActiveItems } from '@/features/items/api'
import { ItemRow, ItemRowSkeleton } from '@/features/items/ItemRow'
import {
  attentionDetail,
  attentionSummary,
  NO_ITEMS_TO_REMIND,
  REMINDER_GUIDANCE,
  REMINDERS_DESCRIPTION,
  undatedNote,
  URGENCY_LABEL,
} from '@/lib/expiry'
import { groupReminders, type ReminderGroup } from './group'

/**
 * In-app reminders (product decision 8): the household's active items whose labelled date has
 * passed, is today, or is coming up, grouped by the shared urgency rules. Built from the same
 * active-items query as Today and Inventory, so it is always in step with them.
 */
export function RemindersPage() {
  const items = useActiveItems()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reminders" description={REMINDERS_DESCRIPTION} />
      <Content items={items} />
    </div>
  )
}

function Content({ items }: { items: ReturnType<typeof useActiveItems> }) {
  if (items.isPending) {
    return (
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-busy>
        <span className="sr-only" role="status">
          Loading reminders…
        </span>
        {Array.from({ length: 4 }, (_, i) => (
          <ItemRowSkeleton key={i} />
        ))}
      </div>
    )
  }

  const retry = (
    <Button variant="secondary" onClick={() => items.refetch()} loading={items.isFetching}>
      Try again
    </Button>
  )

  if (!items.data) {
    return (
      <EmptyState
        icon="bell"
        title="We couldn’t load your reminders"
        body="Check your connection and try again."
        action={retry}
      />
    )
  }

  const { groups, total, undated } = groupReminders(items.data)

  return (
    <>
      {items.isError && (
        <Notice tone="error" actions={retry}>
          We couldn’t refresh your reminders. They may be out of date.
        </Notice>
      )}

      {items.data.length === 0 ? (
        <EmptyState
          icon="inventory"
          title="Nothing to remind you about yet"
          body={NO_ITEMS_TO_REMIND}
          action={<ButtonLink to="/add">Add an item</ButtonLink>}
        />
      ) : total === 0 ? (
        <EmptyState
          icon="leaf"
          title={attentionSummary(0)}
          body={attentionDetail(0)}
          action={
            <ButtonLink to="/inventory" variant="secondary">
              View inventory
            </ButtonLink>
          }
        />
      ) : (
        <>
          <p className="text-sm font-bold text-charcoal tabular-nums" aria-live="polite">
            {attentionSummary(total)}
          </p>
          {groups.map((group) => (
            <Group key={group.urgency} group={group} />
          ))}
        </>
      )}

      {undated > 0 && (
        <aside
          aria-label={URGENCY_LABEL.none}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-(--radius-panel) bg-sage p-5"
        >
          <StatusBadge urgency="none" />
          {/* Starts at 12rem (not 0), so on phones it wraps under the badge instead of being
              squeezed beside it; on wider screens it still fills the row between badge and link. */}
          <p className="min-w-0 grow basis-48 text-sm text-charcoal">{undatedNote(undated)}</p>
          <Link
            to="/inventory"
            className="text-label font-bold text-forest underline-offset-2 hover:underline"
          >
            View inventory <span className="inline-block rtl-flip">→</span>
          </Link>
        </aside>
      )}
    </>
  )
}

function Group({ group }: { group: ReminderGroup }) {
  const headingId = `reminders-${group.urgency}`
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2
          id={headingId}
          className="flex items-center gap-3 font-display text-h2 font-bold text-charcoal"
        >
          {URGENCY_LABEL[group.urgency]}
          <span className="text-sm font-semibold text-muted tabular-nums">
            <span className="sr-only">: </span>
            {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
          </span>
        </h2>
        <p className="text-sm text-muted">{REMINDER_GUIDANCE[group.urgency]}</p>
      </div>
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {group.items.map((item) => (
          <li key={item.id}>
            <ItemRow item={item} emphasizeDate />
          </li>
        ))}
      </ul>
    </section>
  )
}
