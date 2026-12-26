import { format } from 'date-fns'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { Button, ButtonLink } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { EmptyState } from '@/components/ui/EmptyState'
import { Notice } from '@/components/ui/Notice'
import { RefreshNotice } from '@/components/ui/RefreshNotice'
import { StatusBadge } from '@/components/ui/StatusBadge'
import { DATE_TYPE_LABEL, describeDate, NEXT_STEP } from '@/lib/expiry'
import { formatDate, formatKWD, formatQuantity } from '@/lib/format'
import { useItem, useSetItemStatus, type ItemStatus, type ItemWithUrgency } from './api'
import { BackLink } from './BackLink'
import { CategoryIcon } from './CategoryIcon'
import { ItemNotFound } from './EditItemPage'
import { saveErrorMessage } from './errors'
import { isUuid, STORAGE_OPTIONS } from './item-schema'
import { backTarget, withoutNotice, type ItemNavState } from './navigation'
import { useLocalToday } from './useLocalToday'

type Closing = Exclude<ItemStatus, 'active'>

const CLOSE_COPY: Record<Closing, { verb: string; done: string }> = {
  used: { verb: 'Mark as used', done: 'Marked as used' },
  discarded: { verb: 'Mark as discarded', done: 'Marked as discarded' },
}

const storageLabel = (value: string) =>
  STORAGE_OPTIONS.find((o) => o.value === value)?.label ?? value

/** WF-04 · Item Details, styled with the UI-04 header and hi-fi tokens. */
export function ItemDetailsPage() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const navState = location.state as ItemNavState
  const item = useItem(id)
  const setStatus = useSetItemStatus()
  const [confirming, setConfirming] = useState<Closing | null>(null)
  const [changed, setChanged] = useState<ItemStatus | null>(null)
  const [statusError, setStatusError] = useState<string>()

  // One-time notice from Add/Edit: keep it for this visit, then drop it from the
  // history entry (keeping `from` for the back link) so it never comes back.
  const [arrivalNotice] = useState(navState?.notice)
  useEffect(() => {
    if (navState?.notice) {
      navigate(location.pathname + location.search, {
        replace: true,
        state: withoutNotice(navState),
      })
    }
  }, [navState, navigate, location.pathname, location.search])

  if (!isUuid(id) || item.data === null) return <ItemNotFound />
  if (item.isPending) return <DetailsSkeleton />
  if (item.data === undefined) {
    return (
      <div className="flex flex-col gap-6">
        <BackLink />
        <EmptyState
          title="We couldn’t load this item"
          body="Check your connection and try again."
          action={<Button onClick={() => item.refetch()}>Try again</Button>}
        />
      </div>
    )
  }

  const data = item.data
  const active = data.status === 'active'

  const changeStatus = async (status: ItemStatus) => {
    setStatusError(undefined)
    try {
      await setStatus.mutateAsync({ id: data.id, status })
      setConfirming(null)
      setChanged(status)
    } catch (e) {
      setStatusError(saveErrorMessage(e))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink />

      {item.isError && (
        <RefreshNotice onRetry={() => item.refetch()} retrying={item.isFetching}>
          We couldn’t refresh this item. It may be out of date.
        </RefreshNotice>
      )}

      <Notices
        changed={changed}
        fromNav={arrivalNotice}
        back={backTarget(navState)}
        onUndo={() => changeStatus('active')}
        undoing={setStatus.isPending && !confirming}
        error={!confirming ? statusError : undefined}
      />

      {/* Phones: one column, with the actions straight after the guidance so they are on the first
          screen. Desktop: the information is placed above the actions in the second column. The
          information has nothing to focus, so keyboard order matches what is seen in both. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
        <div className="flex flex-col gap-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <Hero item={data} />
          {active && (
            <aside className="flex gap-3 rounded-(--radius-panel) bg-sage px-4 py-4">
              <Icon name="lightbulb" size={22} className="shrink-0 text-forest" />
              <div className="flex flex-col gap-0.5">
                <h2 className="text-label font-bold text-charcoal">What next?</h2>
                <p className="text-label text-charcoal">{NEXT_STEP[data.urgency]}</p>
              </div>
            </aside>
          )}
        </div>

        <div className="flex flex-col gap-2.5 lg:col-start-2 lg:row-start-2">
          {active ? (
            <>
              <Button block onClick={() => setConfirming('used')}>
                Mark as used
              </Button>
              <ButtonLink
                to={`/items/${data.id}/edit`}
                state={{ from: navState?.from } satisfies ItemNavState}
                variant="secondary"
                block
              >
                Edit item
              </ButtonLink>
              <Button variant="danger" block onClick={() => setConfirming('discarded')}>
                Mark as discarded
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              block
              loading={setStatus.isPending}
              onClick={() => changeStatus('active')}
            >
              Move back to inventory
            </Button>
          )}
        </div>

        <div className="lg:col-start-2 lg:row-start-1">
          <InfoList item={data} />
        </div>
      </div>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? `${CLOSE_COPY[confirming].verb}?` : ''}
        confirmLabel={confirming ? CLOSE_COPY[confirming].verb : ''}
        busy={setStatus.isPending}
        error={confirming ? statusError : undefined}
        onCancel={() => {
          setConfirming(null)
          setStatusError(undefined)
        }}
        onConfirm={() => confirming && changeStatus(confirming)}
      >
        <p>
          <strong className="font-bold">{data.name}</strong> will leave your inventory and stay in
          your history. You can move it back later.
        </p>
      </ConfirmDialog>
    </div>
  )
}

function Notices({
  changed,
  fromNav,
  back,
  onUndo,
  undoing,
  error,
}: {
  changed: ItemStatus | null
  fromNav: 'added' | 'saved' | undefined
  back: ReturnType<typeof backTarget>
  onUndo: () => void
  undoing: boolean
  error?: string
}) {
  if (error) return <Notice tone="error">{error}</Notice>
  if (changed === 'used' || changed === 'discarded') {
    return (
      <Notice
        actions={
          <>
            <button
              type="button"
              onClick={onUndo}
              disabled={undoing}
              className="font-bold underline underline-offset-2"
            >
              {undoing ? 'Undoing…' : 'Undo'}
            </button>
            <Link to={back.to} className="font-bold underline underline-offset-2">
              Back to {back.label === 'Inventory' ? 'inventory' : back.label}
            </Link>
          </>
        }
      >
        {CLOSE_COPY[changed].done}. It’s no longer in your inventory.
      </Notice>
    )
  }
  if (changed === 'active') return <Notice>Moved back to your inventory.</Notice>
  if (fromNav === 'added') {
    return (
      <Notice
        actions={
          <Link to="/add" className="font-bold underline underline-offset-2">
            Add another
          </Link>
        }
      >
        Added to your inventory.
      </Notice>
    )
  }
  if (fromNav === 'saved') return <Notice>Changes saved.</Notice>
  return null
}

function Hero({ item }: { item: ItemWithUrgency }) {
  const today = useLocalToday()
  const closedOn = item.status_changed_at && format(new Date(item.status_changed_at), 'd MMM yyyy')
  return (
    <section className="flex flex-col items-center gap-3 rounded-(--radius-hero) bg-sage px-6 py-8 text-center">
      <span className="grid size-[72px] place-items-center rounded-(--radius-panel) bg-white">
        <CategoryIcon icon={item.category?.icon} size={32} />
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="font-display text-h1 font-bold break-words text-charcoal">{item.name}</h1>
        <p className="text-sm text-charcoal">
          {[item.category?.name, storageLabel(item.storage)].filter(Boolean).join(' · ')}
        </p>
      </div>
      {item.status === 'active' ? (
        <>
          <StatusBadge urgency={item.urgency} surface="sage" />
          <p className="text-label text-charcoal tabular-nums">
            {describeDate(item.date_type, item.date, today)}
          </p>
        </>
      ) : (
        <span className="inline-flex h-[26px] items-center rounded-full bg-surface px-3 text-2xs font-semibold text-forest tabular-nums">
          {item.status === 'used' ? 'Used' : 'Discarded'}
          {closedOn && ` · ${closedOn}`}
        </span>
      )}
    </section>
  )
}

function InfoList({ item }: { item: ItemWithUrgency }) {
  const rows: [string, string][] = [
    ['Quantity', formatQuantity(item.quantity, item.unit)],
    ['Storage', storageLabel(item.storage)],
    ['Date type', item.date_type ? DATE_TYPE_LABEL[item.date_type] : 'Not recorded'],
    ['Labelled date', item.date ? formatDate(item.date) : 'No date recorded'],
    ['Added', format(new Date(item.added_at), 'd MMM yyyy')],
    [
      'Purchase price',
      item.purchase_price != null ? formatKWD(item.purchase_price) : 'Not recorded',
    ],
  ]
  return (
    <section aria-labelledby="item-information" className="flex flex-col gap-3">
      <h2 id="item-information" className="font-display text-h3 font-bold text-charcoal">
        Item information
      </h2>
      <dl className="flex flex-col divide-y divide-line rounded-(--radius-panel) bg-white px-5">
        {rows.map(([term, value]) => (
          <div key={term} className="flex items-center justify-between gap-4 py-3.5">
            <dt className="text-sm text-muted">{term}</dt>
            <dd className="text-end text-sm font-semibold text-charcoal tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function DetailsSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <span className="sr-only" role="status">
        Loading item…
      </span>
      <span className="h-11 w-28 animate-pulse rounded bg-sage/70" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-8">
        <div className="h-64 animate-pulse rounded-(--radius-hero) bg-sage/70" />
        <div className="h-72 animate-pulse rounded-(--radius-panel) bg-white/70" />
      </div>
    </div>
  )
}
