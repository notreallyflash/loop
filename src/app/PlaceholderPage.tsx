import { EmptyState } from '@/components/ui/EmptyState'
import { PageHeader } from '@/components/ui/PageHeader'
import type { IconName } from '@/components/icons/Icon'

/** Temporary route content until the screen is built on its scheduled day. */
export function PlaceholderPage({
  title,
  description,
  icon,
  day,
}: {
  title: string
  description: string
  icon: IconName
  day: string
}) {
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={title} description={description} />
      <EmptyState icon={icon} title="Coming soon" body={`This screen is scheduled for ${day}.`} />
    </div>
  )
}
