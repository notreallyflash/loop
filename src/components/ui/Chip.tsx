import clsx from 'clsx'
import type { ButtonHTMLAttributes } from 'react'

type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }

/** Pill filter chip — UI-02 storage filters (36px, sage / forest when selected). */
export function Chip({ selected, className, children, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={clsx(
        'inline-flex h-9 items-center rounded-full px-4 text-label font-medium transition-colors',
        selected ? 'bg-forest text-ivory' : 'bg-sage text-forest hover:bg-sage/70',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
