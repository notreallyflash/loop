import type { ReactNode } from 'react'

type PageHeaderProps = {
  title: string
  eyebrow?: string
  description?: string
  actions?: ReactNode
}

/** Page title block: "Good evening," / "What needs your attention?" (UI-01). */
export function PageHeader({ title, eyebrow, description, actions }: PageHeaderProps) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-1">
        {eyebrow && <p className="text-sm font-bold text-muted">{eyebrow}</p>}
        <h1 className="font-display text-h1 font-bold text-charcoal">{title}</h1>
        {description && <p className="text-sm font-medium text-charcoal">{description}</p>}
      </div>
      {actions}
    </header>
  )
}

/** Section heading with optional trailing link: "Check first · View inventory →". */
export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 className="font-display text-h2 font-bold text-charcoal">{title}</h2>
      {action}
    </div>
  )
}
