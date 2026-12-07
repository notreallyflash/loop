import clsx from 'clsx'
import type { ReactNode } from 'react'

type NoticeProps = {
  tone?: 'success' | 'error'
  children: ReactNode
  /** Links or buttons shown after the message. */
  actions?: ReactNode
  className?: string
}

/**
 * Inline message. Success uses the lime accent with forest text; errors use
 * the approved rose status pair. Announced to screen readers.
 */
export function Notice({ tone = 'success', children, actions, className }: NoticeProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-(--radius-card) px-4 py-3 text-sm font-semibold',
        tone === 'success' ? 'bg-lime text-forest' : 'bg-rose text-rose-ink',
        className,
      )}
    >
      <span>{children}</span>
      {actions && <span className="flex flex-wrap items-center gap-4">{actions}</span>}
    </div>
  )
}
