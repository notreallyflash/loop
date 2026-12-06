import { Button } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/PageHeader'
import { useHousehold } from '@/features/items/api'
import { supabase } from '@/lib/supabase'
import { useAuth } from './auth-context'

export function AccountPage() {
  const { session } = useAuth()
  const household = useHousehold()

  return (
    <div className="flex max-w-xl flex-col gap-8">
      <PageHeader title="Account" />
      <dl className="flex flex-col divide-y divide-line rounded-(--radius-panel) bg-white px-5">
        <Row term="Email" value={session?.user.email ?? ''} />
        <Row term="Household" value={household.data?.name ?? '…'} />
        <Row term="Currency" value={household.data?.currency ?? '…'} />
      </dl>
      <Button variant="secondary" onClick={() => supabase.auth.signOut()} className="self-start">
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
