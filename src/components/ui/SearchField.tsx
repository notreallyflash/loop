import clsx from 'clsx'
import type { InputHTMLAttributes } from 'react'
import { Icon } from '@/components/icons/Icon'

type SearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  /** Accessible name; the field itself shows only a placeholder. */
  label: string
}

/** White search field with the Figma search icon (WF-02), 10px radius like UI-03 inputs. */
export function SearchField({ label, className, ...rest }: SearchFieldProps) {
  return (
    <div className={clsx('relative', className)}>
      <Icon
        name="search"
        size={16}
        className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        type="search"
        aria-label={label}
        className="h-[41px] w-full rounded-(--radius-field) bg-white ps-11 pe-4 text-sm font-medium text-charcoal ring-1 ring-transparent placeholder:text-muted focus:ring-forest focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
        {...rest}
      />
    </div>
  )
}
