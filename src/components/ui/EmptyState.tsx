import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/icons/Icon'

type EmptyStateProps = { icon?: IconName; title: string; body?: string; action?: ReactNode }

export function EmptyState({ icon = 'leaf', title, body, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-(--radius-panel) bg-sage px-6 py-10 text-center">
      <Icon name={icon} size={28} className="text-forest" />
      <p className="font-display text-h2 font-bold text-forest">{title}</p>
      {body && <p className="max-w-sm text-sm text-charcoal">{body}</p>}
      {action}
    </div>
  )
}
