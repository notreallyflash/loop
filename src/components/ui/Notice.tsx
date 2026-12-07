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
 * Inline message in the success (lime) or danger (rose) feedback tokens.
 * Announced to screen readers.
 */
export function Notice({ tone = 'success', children, actions, className }: NoticeProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={clsx(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-(--radius-card) px-4 py-3 text-sm font-semibold',
        tone === 'success' ? 'bg-success text-success-ink' : 'bg-danger text-danger-ink',
        className,
      )}
    >
      <span>{children}</span>
      {actions && <span className="flex flex-wrap items-center gap-4">{actions}</span>}
    </div>
  )
}
