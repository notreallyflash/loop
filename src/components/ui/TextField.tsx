import clsx from 'clsx'
import { useId, type InputHTMLAttributes } from 'react'

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  hint?: string
}

/** White 41px field, 10px radius — UI-03 inputs. */
export function TextField({
  label,
  error,
  hint,
  className,
  id,
  required,
  ...rest
}: TextFieldProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined

  return (
    <div className={clsx('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-xs font-semibold text-charcoal">
        {label}
        {required && <span aria-hidden> *</span>}
      </label>
      <input
        id={inputId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={clsx(
          'h-[41px] rounded-(--radius-field) bg-white px-4 text-sm font-medium text-charcoal placeholder:text-muted',
          'ring-1 ring-transparent focus:ring-forest focus:outline-none',
          error && 'ring-danger-ink',
        )}
        {...rest}
      />
      {error ? (
        <p id={`${inputId}-error`} className="text-xs font-medium text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
