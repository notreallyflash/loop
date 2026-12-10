import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import { RefreshNotice } from '@/components/ui/RefreshNotice'
import { Spinner } from '@/components/ui/Spinner'
import { Button, ButtonLink } from '@/components/ui/Button'
import { useItem, useUpdateItem, type ItemStatus } from './api'
import { BackLink } from './BackLink'
import { saveErrorMessage } from './errors'
import { isUuid, toFormValues } from './item-schema'
import { ItemForm } from './ItemForm'
import type { ItemNavState } from './navigation'

/** Edit an item with the UI-03 form, prefilled. */
export function EditItemPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as ItemNavState)?.from
  const item = useItem(id)
  const update = useUpdateItem()
  const [error, setError] = useState<string>()

  if (!isUuid(id) || item.data === null) return <ItemNotFound />
  if (item.isPending) return <Spinner />
  if (item.data === undefined) {
    return (
      <EmptyState
        title="We couldn’t load this item"
        body="Check your connection and try again."
        action={<Button onClick={() => item.refetch()}>Try again</Button>}
      />
    )
  }
  if (item.data.status !== 'active') {
    return <ItemNotEditable id={id} status={item.data.status} from={from} />
  }

  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <PageHeader title="Edit item" description={item.data.name} />
      {item.isError && (
        <RefreshNotice onRetry={() => item.refetch()} retrying={item.isFetching}>
          We couldn’t refresh this item. What you’ve typed is still here.
        </RefreshNotice>
      )}
      <ItemForm
        defaultValues={toFormValues(item.data)}
        submitLabel="Save changes"
        cancelTo={`/items/${id}`}
        cancelState={{ from } satisfies ItemNavState}
        submitError={error}
        onSubmit={async (payload) => {
          setError(undefined)
          try {
            await update.mutateAsync({ id, payload })
            navigate(`/items/${id}`, {
              replace: true,
              state: { from, notice: 'saved' } satisfies ItemNavState,
            })
          } catch (e) {
            setError(saveErrorMessage(e))
            throw e
          }
        }}
      />
    </div>
  )
}

/**
 * Used and discarded items are history: reached via a typed /edit URL, explain
 * why instead of showing a form, and point back to the item (where it can be
 * moved back to the inventory first).
 */
function ItemNotEditable({
  id,
  status,
  from,
}: {
  id: string
  status: Exclude<ItemStatus, 'active'>
  from: string | undefined
}) {
  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <EmptyState
        icon="package"
        title="This item can’t be edited"
        body={`It was marked as ${status} and is part of your history. To change it, move it back to your inventory first.`}
        action={
          <ButtonLink to={`/items/${id}`} state={{ from } satisfies ItemNavState}>
            View item
          </ButtonLink>
        }
      />
    </div>
  )
}

export function ItemNotFound() {
  return (
    <div className="flex flex-col gap-6">
      <BackLink />
      <EmptyState
        icon="package"
        title="We couldn’t find that item"
        body="It may have been removed, or the link isn’t quite right."
        action={<ButtonLink to="/inventory">Go to inventory</ButtonLink>}
      />
    </div>
  )
}
