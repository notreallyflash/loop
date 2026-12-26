import clsx from 'clsx'
import { Link } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { Button, ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { RefreshNotice } from '@/components/ui/RefreshNotice'
import { PageHeader, SectionHeader } from '@/components/ui/PageHeader'
import { useActiveItems, useHousehold } from '@/features/items/api'
import { ItemRow, ItemRowSkeleton } from '@/features/items/ItemRow'
import { groupReminders, type Reminders } from '@/features/reminders/group'
import { ALL_CLEAR, attentionDetail, attentionSummary, URGENCY_LABEL } from '@/lib/expiry'
import { greeting } from '@/lib/format'
import { CHECK_FIRST_LIMIT, pickCheckFirst } from './check-first'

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
  // today's local date even if the items were fetched before midnight. Today shows a few of them.
  const reminders = groupReminders(items.data)
  const { attention } = reminders
  const checkFirst = pickCheckFirst(attention)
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

      <Hero reminders={reminders} empty={total === 0} />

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

const heroClasses =
  'flex min-h-40 flex-col gap-3 rounded-(--radius-hero) bg-forest p-5 text-ivory lg:flex-row lg:items-end lg:justify-between lg:gap-8 lg:p-8'

/**
 * How many items need attention and how that splits by urgency. The card is one link, so its focus
 * ring falls on the page rather than on forest. With no items it isn't a link: the empty state
 * below has the action.
 */
function Hero({ reminders, empty }: { reminders: Reminders; empty: boolean }) {
  const { groups, total } = reminders

  const summary = (
    <div className="flex flex-col gap-2">
      {/* The heading and the count already say "attention": this only labels the card. */}
      <p className="text-xs font-medium tracking-wide text-lime uppercase">{TODAY_CARD_LABEL}</p>
      {total > 0 ? (
        <>
          <p className="font-display font-bold">
            <span className="text-display">{total}</span>
            {attentionSummary(total).slice(String(total).length)}
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-sage">
            {groups.map((group, i) => (
              <span key={group.urgency} className="whitespace-nowrap">
                {URGENCY_LABEL[group.urgency]}{' '}
                <span className="font-bold text-ivory tabular-nums">{group.items.length}</span>
                {i < groups.length - 1 && <span className="sr-only">, </span>}
              </span>
            ))}
          </p>
        </>
      ) : (
        <>
          <p className="font-display text-h2 font-bold">{attentionSummary(0)}</p>
          <p className="text-sm text-sage">
            {empty ? 'Add items to see what to check first.' : attentionDetail(0)}
          </p>
        </>
      )}
    </div>
  )

  if (empty) return <div className={heroClasses}>{summary}</div>

  const action = total === 0 ? 'View inventory' : total === 1 ? 'Review' : 'Review all'
  return (
    <Link to={total > 0 ? '/reminders' : '/inventory'} className={clsx('group', heroClasses)}>
      {summary}
      <span className="inline-flex shrink-0 items-center gap-2 text-label font-bold text-lime">
        {action}
        <Icon
          name="arrow-right"
          size={18}
          className="transition-transform group-hover:translate-x-1 rtl:group-hover:-translate-x-1"
        />
      </span>
    </Link>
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
      <div aria-hidden className="min-h-40 animate-pulse rounded-(--radius-hero) bg-sage/70" />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <ItemRowSkeleton key={i} />
        ))}
      </div>
    </div>
  )
}
