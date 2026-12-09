import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/PageHeader'
import { Notice } from '@/components/ui/Notice'
import { useHousehold } from '@/features/items/api'
import { useAuth } from './auth-context'
import { useSignOut } from './useSignOut'

export function AccountPage() {
  const { session } = useAuth()
  const household = useHousehold()
  const { signOut, pending, error: signOutError } = useSignOut()

  return (
    <div className="flex max-w-xl flex-col gap-8">
      <PageHeader title="Account" />
      <dl className="flex flex-col divide-y divide-line rounded-(--radius-panel) bg-white px-5">
        <Row term="Email" value={session?.user.email ?? ''} />
        <Row term="Household" value={household.data?.name ?? '…'} />
        <Row term="Currency" value={household.data?.currency ?? '…'} />
      </dl>
      {signOutError && <Notice tone="error">{signOutError}</Notice>}
      <Button
        variant="secondary"
        onClick={() => void signOut()}
        loading={pending}
        className="self-start"
      >
        Sign out
      </Button>
    </div>
  )
}

function Row({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <dt className="text-sm text-muted">{term}</dt>
      <dd className="truncate text-sm font-semibold text-charcoal">{value}</dd>
    </div>
  )
}
