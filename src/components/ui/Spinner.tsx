import clsx from 'clsx'

export function Spinner({ fullPage, label = 'Loading' }: { fullPage?: boolean; label?: string }) {
  return (
    <div
      role="status"
      className={clsx('flex items-center justify-center', fullPage ? 'min-h-dvh' : 'py-12')}
    >
      <span className="size-6 animate-spin rounded-full border-2 border-sage border-t-forest" />
      <span className="sr-only">{label}</span>
    </div>
  )
}
