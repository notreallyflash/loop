import clsx from 'clsx'
import { useId, type Ref } from 'react'

type ChoiceGroupProps<T extends string> = {
  label: string
  name: string
  value: T | ''
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  error?: string
  /** Help for the current choice, shown under the buttons. An error takes its place. */
  hint?: string
  /** Shows a visual asterisk, hidden from screen readers like the other fields. */
  required?: boolean
  /**
   * Attached to the first radio, so a form library can move focus into the
   * group when it is invalid (react-hook-form's Controller `field.ref`).
   */
  ref?: Ref<HTMLInputElement>
  className?: string
}

/**
 * Radio group drawn as UI-03's date-type buttons: forest when selected, white
 * otherwise, 40px tall, two per row. Native radios keep arrow-key navigation.
 */
export function ChoiceGroup<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
  error,
  hint,
  required,
  ref,
  className,
}: ChoiceGroupProps<T>) {
  const id = useId()
  return (
    <fieldset
      className={clsx('flex flex-col gap-1.5', className)}
      aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
    >
      <legend className="mb-1.5 text-xs font-semibold text-charcoal">
        {label}
        {required && <span aria-hidden> *</span>}
      </legend>
      <div className="grid grid-cols-2 gap-2.5">
        {options.map((o, i) => (
          <label
            key={o.value}
            className={clsx(
              'relative flex h-10 cursor-pointer items-center justify-center rounded-(--radius-field) px-3 text-xs font-semibold transition-colors',
              'has-focus-visible:ring-2 has-focus-visible:ring-forest has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-ivory',
              value === o.value ? 'bg-forest text-white' : 'bg-white text-charcoal hover:bg-sage',
              error && value !== o.value && 'ring-1 ring-danger-ink',
            )}
          >
            <input
              ref={i === 0 ? ref : undefined}
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              aria-invalid={error ? true : undefined}
              // Invisible but full-size, so the whole button is the radio's hit area.
              className="absolute inset-0 cursor-pointer appearance-none rounded-(--radius-field) opacity-0"
            />
            {o.label}
          </label>
        ))}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs font-medium text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </fieldset>
  )
}
