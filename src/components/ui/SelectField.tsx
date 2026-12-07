import clsx from 'clsx'
import { useId, type SelectHTMLAttributes } from 'react'
import { Icon } from '@/components/icons/Icon'

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  error?: string
  options: { value: string; label: string }[]
  /** Shown as a disabled first option when nothing is chosen yet. */
  placeholder?: string
}

/** White 41px select with the Figma menu-down chevron — UI-03 "Vegetables" / "Fridge". */
export function SelectField({
  label,
  error,
  options,
  placeholder,
  className,
  id,
  required,
  ...rest
}: SelectFieldProps) {
  const autoId = useId()
  const selectId = id ?? autoId

  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={selectId} className="text-xs font-semibold text-charcoal">
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      <div className="relative">
        <select
          id={selectId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${selectId}-error` : undefined}
          className={clsx(
            'h-[41px] w-full appearance-none rounded-(--radius-field) bg-white ps-4 pe-10 text-sm font-medium text-charcoal',
            'ring-1 ring-transparent focus:ring-forest focus:outline-none disabled:opacity-60',
            error && 'ring-danger-ink',
          )}
          {...rest}
        >
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon
          name="chevron-down"
          size={20}
          className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-charcoal"
        />
      </div>
      {error && (
        <p id={`${selectId}-error`} className="text-xs font-medium text-danger-ink">
          {error}
        </p>
      )}
    </div>
  )
}
