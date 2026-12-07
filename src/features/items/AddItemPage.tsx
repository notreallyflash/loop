import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { PageHeader } from '@/components/ui/PageHeader'
import { useCreateItem, useHousehold } from './api'
import { saveErrorMessage } from './errors'
import { EMPTY_ITEM_FORM } from './item-schema'
import { ItemForm } from './ItemForm'
import { backTarget, type ItemNavState } from './navigation'

/** UI-03 · Add Item. */
export function AddItemPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const household = useHousehold()
  const create = useCreateItem()
  const [error, setError] = useState<string>()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Add an item" description="Add something to your household inventory." />

      {/* Barcode scanning is deferred (product decision 7); the card is shown, not active. */}
      <div
        aria-disabled
        className="flex items-center gap-4 rounded-(--radius-panel) bg-sage px-6 py-5 lg:max-w-xl"
      >
        <Icon name="barcode" size={29} className="shrink-0 text-forest" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-body font-bold text-charcoal">Scan a product</p>
          <p className="text-xs font-bold text-charcoal">Capture product details with a barcode</p>
        </div>
        <span className="rounded-full bg-white/70 px-3 py-1 text-2xs font-semibold whitespace-nowrap text-muted">
          Coming soon
        </span>
      </div>

      <p className="-mt-3 text-xs font-medium text-charcoal">Or add manually</p>

      <ItemForm
        defaultValues={EMPTY_ITEM_FORM}
        submitLabel="Save to inventory"
        cancelTo={backTarget(location.state as ItemNavState).to}
        submitError={error}
        onSubmit={async (payload) => {
          setError(undefined)
          try {
            const hh = household.data ?? (await household.refetch()).data
            if (!hh) throw new Error('No household')
            const { id } = await create.mutateAsync({ householdId: hh.id, payload })
            navigate(`/items/${id}`, { state: { notice: 'added' } satisfies ItemNavState })
          } catch (e) {
            setError(saveErrorMessage(e))
            throw e
          }
        }}
      />
    </div>
  )
}
