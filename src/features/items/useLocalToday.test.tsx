import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDayKey, msUntilNextLocalMidnight, useLocalToday } from './useLocalToday'

// Local wall-clock times (no "Z"), so the tests hold in any time zone.
const at = (y: number, m: number, d: number, h = 0, min = 0, s = 0) =>
  new Date(y, m - 1, d, h, min, s)

let renders = 0
function Probe() {
  const today = useLocalToday()
  renders++
  return <p data-testid="day">{localDayKey(today)}</p>
}
const shown = () => screen.getByTestId('day').textContent

beforeEach(() => {
  renders = 0
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('msUntilNextLocalMidnight', () => {
  it('counts to the start of the next local day', () => {
    expect(msUntilNextLocalMidnight(at(2026, 12, 9, 23, 59))).toBe(60_000)
    expect(msUntilNextLocalMidnight(at(2026, 12, 9, 0, 0))).toBe(24 * 3_600_000)
  })
})

describe('useLocalToday', () => {
  it('returns the local day at local midnight', () => {
    vi.setSystemTime(at(2026, 12, 9, 15, 30))
    const { result } = renderHook(() => useLocalToday())
    expect(result.current).toEqual(at(2026, 12, 9))
  })

  it('does not re-render before midnight, then re-renders once at local midnight', () => {
    vi.setSystemTime(at(2026, 12, 9, 23, 59, 0))
    render(<Probe />)
    expect(shown()).toBe('2026-12-09')
    expect(renders).toBe(1)

    act(() => vi.advanceTimersByTime(59_000))
    expect(shown()).toBe('2026-12-09')
    expect(renders).toBe(1)

    act(() => vi.advanceTimersByTime(1_000))
    expect(shown()).toBe('2026-12-10')
    expect(renders).toBe(2)
  })

  it('re-arms for the following midnight', () => {
    vi.setSystemTime(at(2026, 12, 9, 23, 59, 0))
    render(<Probe />)
    act(() => vi.advanceTimersByTime(60_000))
    expect(shown()).toBe('2026-12-10')
    expect(vi.getTimerCount()).toBe(1)

    act(() => vi.advanceTimersByTime(24 * 3_600_000 - 1))
    expect(shown()).toBe('2026-12-10')
    act(() => vi.advanceTimersByTime(1))
    expect(shown()).toBe('2026-12-11')
    expect(renders).toBe(3)
  })

  it('re-checks the date when the tab becomes visible after a jump in time', () => {
    vi.setSystemTime(at(2026, 12, 9, 20, 0))
    render(<Probe />)
    // A sleeping device: the clock moves on but the timer has not fired.
    vi.setSystemTime(at(2026, 12, 12, 8, 0))
    expect(shown()).toBe('2026-12-09')

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(shown()).toBe('2026-12-12')
    // Re-aimed at the real next midnight, still a single timer.
    expect(vi.getTimerCount()).toBe(1)
    act(() => vi.advanceTimersByTime(16 * 3_600_000))
    expect(shown()).toBe('2026-12-13')
  })

  it('ignores visibilitychange on the same day (no re-render)', () => {
    vi.setSystemTime(at(2026, 12, 9, 9, 0))
    render(<Probe />)
    vi.setSystemTime(at(2026, 12, 9, 18, 0))
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(renders).toBe(1)
  })

  it('shares one timer and one listener across subscribers', () => {
    const add = vi.spyOn(document, 'addEventListener')
    vi.setSystemTime(at(2026, 12, 9, 12, 0))
    render(
      <>
        <Probe />
        <Probe />
        <Probe />
      </>,
    )
    expect(vi.getTimerCount()).toBe(1)
    expect(add.mock.calls.filter(([type]) => type === 'visibilitychange')).toHaveLength(1)
  })

  it('cleans up its timer and listener on unmount', () => {
    const remove = vi.spyOn(document, 'removeEventListener')
    vi.setSystemTime(at(2026, 12, 9, 12, 0))
    const { unmount } = render(<Probe />)
    expect(vi.getTimerCount()).toBe(1)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    expect(remove.mock.calls.filter(([type]) => type === 'visibilitychange')).toHaveLength(1)

    // A later visibility change reaches nothing.
    vi.setSystemTime(at(2026, 12, 10, 12, 0))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(renders).toBe(1)
  })
})
