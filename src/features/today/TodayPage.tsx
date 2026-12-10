import { Link } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { Button, ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { RefreshNotice } from '@/components/ui/RefreshNotice'
import { PageHeader, SectionHeader } from '@/components/ui/PageHeader'
import { useActiveItems, useHousehold } from '@/features/items/api'
import { ItemRow, ItemRowSkeleton } from '@/features/items/ItemRow'
import { groupReminders } from '@/features/reminders/group'
import { ALL_CLEAR, attentionDetail, attentionSummary } from '@/lib/expiry'
import { greeting } from '@/lib/format'

const CHECK_FIRST_LIMIT = 4
/** Eyebrow on the hero card. Not expiry wording, so it lives here rather than in expiry.ts. */
const TODAY_CARD_LABEL = 'Your day'

/**
 * UI-01 · Today: real data through Auth + RLS, built from shared components.
 */
export function TodayPage() {
  const household = useHousehold()
  const items = useActiveItems()

  if (items.isPending || household.isPending) return <TodaySkeleton />
  if (!items.data) {
    return (
      <EmptyState
        icon="package"
        title="We couldn’t load your items"
        body="Check your connection and try again."
        action={
          <Button variant="secondary" onClick={() => items.refetch()} loading={items.isFetching}>
            Try again
          </Button>
        }
      />
    )
  }

  const total = items.data.length
  // Same list as Reminders (date passed, use today, expiring soon; most urgent first), on
  // today's local date even if the items were fetched before midnight.
  const { attention } = groupReminders(items.data)
  const checkFirst = attention.slice(0, CHECK_FIRST_LIMIT)
  const name = household.data?.displayName

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={`${greeting()}${name ? `, ${name}` : ','}`}
        title="What needs your attention?"
      />

      {items.isError && (
        <RefreshNotice onRetry={() => items.refetch()} retrying={items.isFetching}>
          We couldn’t refresh your items. They may be out of date.
        </RefreshNotice>
      )}

      <Link
        to={attention.length > 0 ? '/reminders' : '/inventory'}
        className="group flex min-h-36 flex-col gap-2 rounded-(--radius-hero) bg-forest p-5 text-ivory lg:min-h-40 lg:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          {/* The heading and the count already say "attention": this only labels the card. */}
          <p className="text-xs font-medium tracking-wide text-lime uppercase">
            {TODAY_CARD_LABEL}
          </p>
          <Icon
            name="arrow-right"
            size={22}
            className="text-lime transition-transform group-hover:translate-x-1 rtl:group-hover:-translate-x-1"
          />
        </div>
        <div className="flex flex-col gap-1">
          <p className="font-display text-h2 font-bold">{attentionSummary(attention.length)}</p>
          <p className="text-sm text-sage">
            {total === 0
              ? 'Add items to see what to check first.'
              : attentionDetail(attention.length)}
          </p>
        </div>
      </Link>

      <section className="flex flex-col gap-4">
        <SectionHeader
          title="Check first"
          action={
            attention.length > CHECK_FIRST_LIMIT ? (
              <Link to="/reminders" className="text-label font-bold text-forest hover:underline">
                All {attention.length} reminders <span className="inline-block rtl-flip">→</span>
              </Link>
            ) : (
              <Link to="/inventory" className="text-label font-bold text-forest hover:underline">
                View inventory <span className="inline-block rtl-flip">→</span>
              </Link>
            )
          }
        />
        {total === 0 ? (
          <EmptyState
            icon="inventory"
            title="Your inventory is empty"
            body="Add the things in your fridge, freezer and pantry to see what needs using first."
            action={<ButtonLink to="/add">Add an item</ButtonLink>}
          />
        ) : checkFirst.length === 0 ? (
          <EmptyState title={ALL_CLEAR.title} body={ALL_CLEAR.body} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {checkFirst.map((item) => (
              <li key={item.id}>
                <ItemRow item={item} variant="compact" />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-(--radius-panel) bg-sage p-5">
        <div className="flex items-center gap-3">
          <Icon name="basket" className="text-forest" />
          <h2 className="text-body font-semibold text-forest">Before you shop</h2>
        </div>
        <p className="text-label text-forest">Check what you already have.</p>
        <Link
          to="/shopping"
          className="self-start text-label font-bold text-forest hover:underline"
        >
          View shopping list <span className="inline-block rtl-flip">→</span>
        </Link>
      </section>
    </div>
  )
}

function TodaySkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-busy>
      <span className="sr-only" role="status">
        Loading your items…
      </span>
      <div aria-hidden className="flex flex-col gap-2">
        <span className="h-4 w-32 animate-pulse rounded bg-sage/70" />
        <span className="h-7 w-64 max-w-full animate-pulse rounded bg-sage/70" />
      </div>
      <div aria-hidden className="min-h-36 animate-pulse rounded-(--radius-hero) bg-sage/70" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <ItemRowSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}
