import clsx from 'clsx'
import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost'

const variants: Record<Variant, string> = {
  // UI-03 "Save to inventory": forest fill, white extra-bold label, 10px radius.
  primary: 'bg-forest text-white hover:bg-forest-hover disabled:opacity-60',
  secondary: 'bg-white text-forest ring-1 ring-line hover:bg-sage/60',
  ghost: 'text-forest hover:bg-sage/60',
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  block?: boolean
  loading?: boolean
}

export function Button({
  variant = 'primary',
  block,
  loading,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-(--radius-field) px-5 text-label font-extrabold transition-colors',
        'disabled:cursor-not-allowed',
        variants[variant],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? 'Please wait…' : children}
    </button>
  )
}
