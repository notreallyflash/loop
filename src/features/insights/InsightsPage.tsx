import clsx from 'clsx'
import { format } from 'date-fns'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { EmptyState } from '@/components/ui/EmptyState'
import { Notice } from '@/components/ui/Notice'
import { PageHeader, SectionHeader } from '@/components/ui/PageHeader'
import type { ItemNavState } from '@/features/items/navigation'
import { formatKWD } from '@/lib/format'
import { useItemHistory, type HistoryItem } from './api'
import {
  describePeriod,
  inPeriod,
  RECENT_DAYS,
  summarise,
  type InsightsPeriod,
  type PeriodSummary,
} from './summary'

const PERIODS: { value: InsightsPeriod; label: string }[] = [
  { value: 'recent', label: `Last ${RECENT_DAYS} days` },
  { value: 'all', label: 'All history' },
]

const RECENT_LIMIT = 6

/**
 * Insights from recorded history only: what was used and discarded, and the purchase prices
 * the household actually entered. No estimates, savings or impact figures.
 */
export function InsightsPage() {
  const history = useItemHistory()
  const [period, setPeriod] = useState<InsightsPeriod>('recent')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Insights"
        description="Based on the items you’ve marked as used or discarded."
      />
      <Content history={history} period={period} onPeriod={setPeriod} />
    </div>
  )
}

function Content({
  history,
  period,
  onPeriod,
}: {
  history: ReturnType<typeof useItemHistory>
  period: InsightsPeriod
  onPeriod: (p: InsightsPeriod) => void
}) {
  if (history.isPending) return <InsightsSkeleton />

  const retry = (
    <Button variant="secondary" onClick={() => history.refetch()} loading={history.isFetching}>
      Try again
    </Button>
  )

  if (!history.data) {
    return (
      <EmptyState
        icon="insights"
        title="We couldn’t load your insights"
        body="Check your connection and try again."
        action={retry}
      />
    )
  }

  if (history.data.length === 0) {
    return (
      <EmptyState
        icon="insights"
        title="No history yet"
        body="When you mark items as used or discarded, LOOP counts them here."
        action={<ButtonLink to="/inventory">Open inventory</ButtonLink>}
      />
    )
  }

  const items = inPeriod(history.data, period)
  const summary = summarise(items)

  return (
    <>
      {history.isError && (
        <Notice tone="error" actions={retry}>
          We couldn’t refresh your insights. They may be out of date.
        </Notice>
      )}

      <div className="flex flex-col gap-2">
        <div role="group" aria-label="Period" className="flex flex-wrap gap-2">
          {PERIODS.map((p) => (
            <Chip key={p.value} selected={period === p.value} onClick={() => onPeriod(p.value)}>
              {p.label}
            </Chip>
          ))}
        </div>
        <p className="text-label text-muted" aria-live="polite">
          {describePeriod(period)}
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="Nothing in this period"
          body={`No items were marked as used or discarded in the last ${RECENT_DAYS} days.`}
          action={
            <Button variant="secondary" onClick={() => onPeriod('all')}>
              View all history
            </Button>
          }
        />
      ) : (
        <>
          <Counts summary={summary} />
          <DiscardedValue summary={summary} />
          <RecentHistory items={items.slice(0, RECENT_LIMIT)} />
        </>
      )}

      <p className="text-xs text-muted">
        Prices are only the ones you recorded; nothing is estimated. An item restored to your
        inventory is no longer counted here.
      </p>
    </>
  )
}

function Counts({ summary }: { summary: PeriodSummary }) {
  const closed = summary.used + summary.discarded
  const usedShare = closed === 0 ? 0 : Math.round((summary.used / closed) * 100)
  return (
    <section
      aria-labelledby="insights-counts"
      className="flex flex-col gap-5 rounded-(--radius-hero) bg-forest p-5 text-ivory lg:p-8"
    >
      <h2 id="insights-counts" className="text-xs font-medium tracking-wide text-lime uppercase">
        Used and discarded
      </h2>
      <dl className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <dt className="text-sm text-sage">Used</dt>
          <dd className="font-display text-display font-bold tabular-nums">{summary.used}</dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className="text-sm text-sage">Discarded</dt>
          <dd className="font-display text-display font-bold tabular-nums">{summary.discarded}</dd>
        </div>
      </dl>
      <div className="flex flex-col gap-2">
        {/* Decorative: the sentence below carries the same figures. */}
        <div aria-hidden className="flex h-2 overflow-hidden rounded-full bg-forest-hover">
          <span className="bg-lime" style={{ width: `${usedShare}%` }} />
        </div>
        <p className="text-sm text-sage">
          {summary.used} of {closed} {closed === 1 ? 'item' : 'items'} used ({usedShare}%)
        </p>
      </div>
    </section>
  )
}

function DiscardedValue({ summary }: { summary: PeriodSummary }) {
  const { discarded, discardedPriced, discardedValue } = summary
  return (
    <section
      aria-labelledby="insights-value"
      className="flex flex-col gap-2 rounded-(--radius-panel) bg-sage p-5"
    >
      <h2 id="insights-value" className="text-body font-semibold text-forest">
        Recorded value of discarded items
      </h2>
      {discarded === 0 ? (
        <p className="text-sm text-charcoal">Nothing was discarded in this period.</p>
      ) : discardedValue === null ? (
        <p className="text-sm text-charcoal">
          No purchase price was recorded for {discarded === 1 ? 'the' : 'any of the'} {discarded}{' '}
          discarded {discarded === 1 ? 'item' : 'items'}.
        </p>
      ) : (
        <>
          <p className="font-display text-h1 font-bold text-forest tabular-nums">
            {formatKWD(discardedValue)}
          </p>
          <p className="text-sm text-charcoal tabular-nums">
            Price recorded for {discardedPriced} of {discarded} discarded{' '}
            {discarded === 1 ? 'item' : 'items'}.
            {discardedPriced < discarded && ' Items without a price aren’t included.'}
          </p>
        </>
      )}
    </section>
  )
}

function RecentHistory({ items }: { items: HistoryItem[] }) {
  return (
    <section className="flex flex-col gap-4">
      <SectionHeader title="Recently used or discarded" />
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {items.map((item) => (
          <li key={item.id}>
            <Link
              to={`/items/${item.id}`}
              state={{ from: '/insights' } satisfies ItemNavState}
              className="flex min-h-17 items-center gap-3 rounded-(--radius-card) bg-surface px-4 py-3 ring-1 ring-line transition-colors ring-inset hover:bg-canvas"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-item font-bold text-charcoal">{item.name}</span>
                <span className="text-xs text-muted tabular-nums">
                  {/* What was recorded when the item was added; not a saving or a loss. */}
                  {item.purchase_price === null
                    ? 'No price recorded'
                    : `Recorded price: ${formatKWD(item.purchase_price)}`}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span
                  className={clsx(
                    'inline-flex h-[26px] items-center rounded-full px-3 text-2xs font-semibold',
                    item.status === 'used'
                      ? 'bg-sage text-forest'
                      : 'bg-canvas text-charcoal ring-1 ring-line ring-inset',
                  )}
                >
                  {item.status === 'used' ? 'Used' : 'Discarded'}
                </span>
                {item.status_changed_at && (
                  <span className="text-2xs text-muted tabular-nums">
                    {format(new Date(item.status_changed_at), 'd MMM yyyy')}
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function InsightsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy>
      <span className="sr-only" role="status">
        Loading insights…
      </span>
      <div aria-hidden className="h-9 w-56 animate-pulse rounded-full bg-sage/70" />
      <div aria-hidden className="h-48 animate-pulse rounded-(--radius-hero) bg-sage/70" />
      <div aria-hidden className="h-28 animate-pulse rounded-(--radius-panel) bg-sage/50" />
    </div>
  )
}
