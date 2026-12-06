import { differenceInCalendarDays, format } from 'date-fns'
import { parseLocalDate } from './expiry'

/** KWD uses 3 decimal places (fils). Western digits until Arabic ships. */
const kwd = new Intl.NumberFormat('en-KW', {
  style: 'currency',
  currency: 'KWD',
  currencyDisplay: 'code',
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
})

export function formatKWD(amount: number): string {
  // Intl inserts a non-breaking space after the code; normalise for display/tests.
  return kwd.format(amount).replace(/ /g, ' ')
}

/** "14 Nov 2026" — matches the Figma item detail screen. */
export function formatDate(iso: string): string {
  return format(parseLocalDate(iso), 'd MMM yyyy')
}

/** "Added today" / "Added 1 d ago" — Figma inventory badge copy. */
export function formatAddedAgo(timestamp: string, now: Date = new Date()): string {
  const days = differenceInCalendarDays(now, new Date(timestamp))
  if (days <= 0) return 'Added today'
  return `Added ${days} d ago`
}

export function formatQuantity(quantity: number, unit: string): string {
  const n = Number.isInteger(quantity) ? String(quantity) : String(Number(quantity.toFixed(2)))
  return `${n} ${unit}`
}

export function greeting(now: Date = new Date()): string {
  const h = now.getHours()
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}
