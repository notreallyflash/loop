import clsx from 'clsx'
import { useId } from 'react'
import { Icon } from '@/components/icons/Icon'

type Option<T extends string> = { value: T; label: string }

type InlineSelectProps<T extends string> = {
  label: string
  value: T
  options: Option<T>[]
  onChange: (value: T) => void
  className?: string
}

/**
 * Text-style select for list controls ("Recently added ↓" in UI-02).
 * A native <select> keeps keyboard, screen reader and mobile pickers working.
 */
export function InlineSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: InlineSelectProps<T>) {
  const id = useId()
  return (
    <div className={clsx('relative flex items-center', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="cursor-pointer appearance-none rounded-(--radius-field) bg-transparent py-2 ps-2 pe-7 text-sm text-charcoal hover:bg-sage/60 focus:ring-1 focus:ring-forest focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon
        name="chevron-down"
        size={20}
        className="pointer-events-none absolute end-1 text-charcoal"
      />
    </div>
  )
}
