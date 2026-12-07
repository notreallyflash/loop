import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import type { IconName } from '@/components/icons/Icon'

/** Temporary route content for screens not built yet. */
export function PlaceholderPage({
  title,
  description,
  icon,
}: {
  title: string
  description: string
  icon: IconName
}) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={title} description={description} />
      <EmptyState icon={icon} title="Coming soon" body="This screen is coming soon." />
    </div>
  )
}
