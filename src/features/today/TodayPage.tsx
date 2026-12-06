import { Link } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader, SectionHeader } from '@/components/ui/PageHeader'
import { Spinner } from '@/components/ui/Spinner'
import { useActiveItems, useHousehold } from '@/features/items/api'
import { ItemRow } from '@/features/items/ItemRow'
import { greeting } from '@/lib/format'

/**
 * Day 1 foundation version of UI-01: real data through Auth + RLS, built from
 * shared components. Full fidelity pass is scheduled for Day 3.
 */
export function TodayPage() {
  const household = useHousehold()
  const items = useActiveItems()

  if (items.isPending || household.isPending) return <Spinner />
  if (items.isError) {
    return <EmptyState title="Couldn’t load your items" body={items.error.message} />
  }

  const attention = items.data.filter(
    (i) => i.urgency === 'today' || i.urgency === 'soon' || i.urgency === 'passed',
  )
  const useFirst = attention.slice(0, 4)
  const name = household.data?.displayName

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={`${greeting()}${name ? `, ${name}` : ','}`}
        title="What needs your attention?"
      />

      <Link
        to="/inventory"
        className="group flex min-h-36 flex-col gap-2 rounded-(--radius-hero) bg-forest p-5 text-ivory lg:min-h-40 lg:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <p className="text-xs font-medium tracking-wide text-lime uppercase">Needs attention</p>
          <Icon
            name="arrow-right"
            size={22}
            className="text-lime transition-transform group-hover:translate-x-1 rtl:group-hover:-translate-x-1"
          />
        </div>
        <div className="flex flex-col gap-1">
          <p className="font-display text-h2 font-bold">
            {attention.length === 0
              ? 'Nothing needs attention'
              : `${attention.length} ${attention.length === 1 ? 'item needs' : 'items need'} your attention`}
          </p>
          <p className="text-sm text-sage">
            {attention.length === 0
              ? 'Everything is comfortably in date.'
              : 'Use these before they expire'}
          </p>
        </div>
      </Link>

      <section className="flex flex-col gap-4">
        <SectionHeader
          title="Use first"
          action={
            <Link to="/inventory" className="text-label font-bold text-forest hover:underline">
              View inventory <span className="inline-block rtl-flip">→</span>
            </Link>
          }
        />
        {useFirst.length === 0 ? (
          <EmptyState title="All clear" body="No items are close to their labelled date." />
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {useFirst.map((item) => (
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
        <span className="text-label font-medium text-muted">Shopping list arrives on Day 8</span>
      </section>
    </div>
  )
}
