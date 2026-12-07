import clsx from 'clsx'
import { URGENCY_LABEL, type Urgency } from '@/lib/expiry'

/*
 * Semantic status tokens (src/styles/index.css): a filled pill with its paired
 * ink, >= 6.7:1. The label always names the status, so colour is never the only
 * signal. (In Figma the status text was coloured on sage, ~1.1:1.)
 */
const styles: Record<Urgency, string> = {
  passed: 'bg-status-passed text-status-passed-ink',
  today: 'bg-status-today text-status-today-ink',
  soon: 'bg-status-soon text-status-soon-ink',
  later: 'bg-status-later text-status-later-ink',
  none: 'bg-status-info text-status-info-ink',
}

/*
 * Fills that would merge with the surface the badge sits on. On a sage surface
 * the sage "Not urgent" fill loses its pill edge, so it becomes white with the
 * same forest ink. Global status tokens are unchanged.
 */
const onSage: Partial<Record<Urgency, string>> = {
  later: 'bg-surface text-status-later-ink',
}

type StatusBadgeProps = {
  urgency: Urgency
  /** Surface the badge sits on. Default: white/ivory (Inventory cards, canvas). */
  surface?: 'default' | 'sage'
  /** Override the default urgency label, e.g. "Expires in 2 days". */
  children?: React.ReactNode
  className?: string
}

export function StatusBadge({
  urgency,
  surface = 'default',
  children,
  className,
}: StatusBadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex h-[26px] items-center rounded-full px-3 text-2xs font-semibold whitespace-nowrap',
        (surface === 'sage' && onSage[urgency]) || styles[urgency],
        className,
      )}
    >
      {children ?? URGENCY_LABEL[urgency]}
    </span>
  )
}
