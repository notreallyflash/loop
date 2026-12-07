import clsx from 'clsx'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const variants: Record<ButtonVariant, string> = {
  // UI-03 "Save to inventory": forest fill, white extra-bold label, 10px radius.
  primary: 'bg-forest text-white hover:bg-forest-hover disabled:opacity-60',
  secondary: 'bg-white text-forest ring-1 ring-line hover:bg-sage/60',
  ghost: 'text-forest hover:bg-sage/60',
  // Destructive but reversible actions (e.g. "Mark as discarded"): quiet, never a fill.
  danger: 'text-danger-ink hover:bg-danger/60',
}

/** Shared by <Button> and links styled as buttons. */
export function buttonClasses(variant: ButtonVariant = 'primary', block = false, extra?: string) {
  return clsx(
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-(--radius-field) px-5 text-label font-extrabold transition-colors',
    'disabled:cursor-not-allowed',
    variants[variant],
    block && 'w-full',
    extra,
  )
}
