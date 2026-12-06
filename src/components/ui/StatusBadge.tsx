import clsx from 'clsx'
import { URGENCY_LABEL, type Urgency } from '@/lib/expiry'

/*
 * Figma hues kept as fills; text is forest for >= 7.9:1 contrast. (In Figma
 * the status text was lime/peach/blue on sage, which is ~1.1:1.)
 */
const styles: Record<Urgency, string> = {
  passed: 'bg-rose text-rose-ink',
  today: 'bg-lime text-forest',
  soon: 'bg-peach text-forest',
  later: 'bg-sky text-forest',
  none: 'bg-white/70 text-muted',
}

type StatusBadgeProps = {
  urgency: Urgency
  /** Override the default urgency label, e.g. "Expires in 2 days". */
  children?: React.ReactNode
  className?: string
}

export function StatusBadge({ urgency, children, className }: StatusBadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex h-[26px] items-center rounded-full px-3 text-2xs font-semibold whitespace-nowrap',
        styles[urgency],
        className,
      )}
    >
      {children ?? URGENCY_LABEL[urgency]}
    </span>
  )
}
