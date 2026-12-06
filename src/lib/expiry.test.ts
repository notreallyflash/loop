import { describe, expect, it } from 'vitest'
import { describeDate, getUrgency, parseLocalDate, URGENCY_RANK } from './expiry'

// Fixed "today": 14 Nov 2026, late evening local time — guards against
// timestamp-based maths flipping the date.
const today = new Date(2026, 10, 14, 23, 30)

describe('getUrgency', () => {
  it.each([
    [null, 'none'],
    ['2026-11-12', 'passed'],
    ['2026-11-13', 'passed'],
    ['2026-11-14', 'today'],
    ['2026-11-15', 'soon'],
    ['2026-11-17', 'soon'], // 3 days — last "soon" day
    ['2026-11-18', 'later'], // 4 days — first "not urgent" day
    ['2027-03-01', 'later'],
  ] as const)('%s → %s', (date, expected) => {
    expect(getUrgency(date, today)).toBe(expected)
  })

  it('respects custom thresholds', () => {
    expect(getUrgency('2026-11-19', today, { soonMaxDays: 7 })).toBe('soon')
  })

  it('ranks the most urgent first', () => {
    const order = (['later', 'none', 'today', 'passed', 'soon'] as const)
      .slice()
      .sort((a, b) => URGENCY_RANK[a] - URGENCY_RANK[b])
    expect(order).toEqual(['passed', 'today', 'soon', 'later', 'none'])
  })
})

describe('describeDate', () => {
  it('keeps each date type distinct', () => {
    expect(describeDate('use_by', '2026-11-16', today)).toBe('Use by in 2 days')
    expect(describeDate('best_before', '2026-11-16', today)).toBe('Best before in 2 days')
    expect(describeDate('expiry', '2026-11-16', today)).toBe('Expires in 2 days')
  })

  it('handles today, tomorrow and past dates', () => {
    expect(describeDate('use_by', '2026-11-14', today)).toBe('Use by today')
    expect(describeDate('expiry', '2026-11-15', today)).toBe('Expires tomorrow')
    expect(describeDate('best_before', '2026-11-13', today)).toBe(
      'Best-before date passed yesterday',
    )
    expect(describeDate('use_by', '2026-11-10', today)).toBe('Use-by date passed 4 days ago')
  })

  it('switches to a calendar date beyond 30 days', () => {
    expect(describeDate('best_before', '2026-12-14', today)).toBe('Best before in 30 days')
    expect(describeDate('best_before', '2026-12-15', today)).toBe('Best before 15 Dec 2026')
    expect(describeDate('expiry', '2027-08-03', today)).toBe('Expires 3 Aug 2027')
  })

  it('reports missing dates', () => {
    expect(describeDate(null, null, today)).toBe('No date recorded')
  })
})

describe('parseLocalDate', () => {
  it('parses as local midnight, not UTC', () => {
    const d = parseLocalDate('2026-11-14')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 10, 14, 0])
  })

  it('rejects malformed input', () => {
    expect(() => parseLocalDate('14/11/2026')).toThrow()
  })
})
