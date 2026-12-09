import { format } from 'date-fns'
import { useMemo, useSyncExternalStore } from 'react'
import { parseLocalDate } from '@/lib/expiry'

/**
 * The current local calendar day, kept current while a page stays open.
 *
 * Urgency is a function of the local calendar date, so a page left open past local midnight
 * must re-derive it. One module-level store serves every subscriber: a single `setTimeout`
 * armed for the next local midnight (re-armed after each tick) plus a `visibilitychange`
 * listener, because background tabs and sleeping devices delay timers. No polling. The timer
 * and listener exist only while at least one component is subscribed.
 */

/** "yyyy-MM-dd" for the local calendar day containing `now`. */
export function localDayKey(now: Date = new Date()): string {
  return format(now, 'yyyy-MM-dd')
}

/** Milliseconds from `now` until the start of the next local calendar day (DST-safe). */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  return Math.max(1, next.getTime() - now.getTime())
}

const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let lastKey = localDayKey()

/** Tells subscribers only when the local day has actually changed. */
function check() {
  const key = localDayKey()
  if (key === lastKey) return
  lastKey = key
  for (const listener of [...listeners]) listener()
}

function arm() {
  clearTimeout(timer)
  timer = setTimeout(() => {
    check()
    arm()
  }, msUntilNextLocalMidnight())
}

function onVisibilityChange() {
  if (document.visibilityState !== 'visible') return
  check()
  // The timer may have been suspended or throttled; aim it at the real next midnight.
  arm()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    lastKey = localDayKey()
    arm()
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearTimeout(timer)
      timer = undefined
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
}

// Read from the clock, so a first render after a long idle never shows a stale day.
const getSnapshot = () => localDayKey()

/** Today's local calendar day as "yyyy-MM-dd". Re-renders once when it changes. */
export function useLocalDayKey(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

/** Today's local calendar day as a Date at local midnight; the same object until the day changes. */
export function useLocalToday(): Date {
  const key = useLocalDayKey()
  return useMemo(() => parseLocalDate(key), [key])
}
