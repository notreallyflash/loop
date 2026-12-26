import { describe, expect, it } from 'vitest'
import {
  attentionAfterCount,
  attentionDetail,
  attentionSummary,
  describeDate,
  getUrgency,
  parseLocalDate,
  undatedNote,
  URGENCY_LABEL,
  URGENCY_RANK,
} from './expiry'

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

  it('maps each boundary to its label', () => {
    expect(
      ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-17', '2026-11-18', null].map(
        (d) => URGENCY_LABEL[getUrgency(d, today)],
      ),
    ).toEqual([
      'Date passed',
      'Use today',
      'Expiring soon',
      'Expiring soon',
      'Not urgent',
      'No date recorded',
    ])
  })

  it.each([
    // [today (local), labelled date, expected]: month, year and leap-day boundaries.
    [new Date(2026, 10, 30), '2026-11-29', 'passed'], // −1
    [new Date(2026, 10, 30), '2026-11-30', 'today'], // 0
    [new Date(2026, 10, 30), '2026-12-01', 'soon'], // 1, next month
    [new Date(2026, 10, 30), '2026-12-03', 'soon'], // 3
    [new Date(2026, 10, 30), '2026-12-04', 'later'], // 4
    [new Date(2026, 11, 31), '2027-01-01', 'soon'], // 1, next year
    [new Date(2026, 11, 31), '2027-01-04', 'later'], // 4, next year
    [new Date(2027, 0, 1), '2026-12-31', 'passed'], // −1, previous year
    [new Date(2028, 1, 28), '2028-02-29', 'soon'], // leap day
    [new Date(2028, 1, 28), '2028-03-03', 'later'], // 4 across a leap day
  ] as const)('on %s, %s → %s', (now, date, expected) => {
    expect(getUrgency(date, now)).toBe(expected)
  })

  it('gives the same answer at any time of the local day', () => {
    // First and last instant of 30 Nov: a timestamp/UTC-based diff would split these.
    const start = new Date(2026, 10, 30, 0, 0, 0, 0)
    const end = new Date(2026, 10, 30, 23, 59, 59, 999)
    for (const date of ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-03', '2026-12-04']) {
      expect(getUrgency(date, start)).toBe(getUrgency(date, end))
    }
    // One millisecond later it is 1 Dec, and every item moves one step on.
    const next = new Date(end.getTime() + 1)
    expect(getUrgency('2026-11-30', next)).toBe('passed')
    expect(getUrgency('2026-12-04', next)).toBe('soon')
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

  it('names each date type the same way at every boundary', () => {
    const at = (date: string) =>
      (['use_by', 'best_before', 'expiry'] as const).map((t) => describeDate(t, date, today))
    expect(at('2026-11-13')).toEqual([
      'Use-by date passed yesterday',
      'Best-before date passed yesterday',
      'Expiry date passed yesterday',
    ])
    expect(at('2026-11-14')).toEqual(['Use by today', 'Best before today', 'Expires today'])
    expect(at('2026-11-15')).toEqual([
      'Use by tomorrow',
      'Best before tomorrow',
      'Expires tomorrow',
    ])
    expect(at('2026-11-17')).toEqual([
      'Use by in 3 days',
      'Best before in 3 days',
      'Expires in 3 days',
    ])
    expect(at('2026-11-18')).toEqual([
      'Use by in 4 days',
      'Best before in 4 days',
      'Expires in 4 days',
    ])
  })
})

describe('attention wording', () => {
  it('summarises the count, singular and plural', () => {
    expect(attentionSummary(0)).toBe('Nothing needs attention')
    expect(attentionSummary(1)).toBe('1 item needs your attention')
    expect(attentionSummary(2)).toBe('2 items need your attention')
    expect(attentionSummary(12)).toMatch(/^\d+ items need your attention$/)
  })

  it('gives the words after the number, matching the headline', () => {
    expect(attentionAfterCount(1)).toBe('item needs your attention')
    expect(attentionAfterCount(2)).toBe('items need your attention')
    for (const n of [1, 2, 10, 123]) {
      expect(`${n} ${attentionAfterCount(n)}`).toBe(attentionSummary(n))
    }
  })

  it('explains the count without naming a date type or making a safety claim', () => {
    expect(attentionDetail(0)).toBe('No labelled dates have passed or fall within the next 3 days.')
    expect(attentionDetail(1)).toBe('Its labelled date has passed or is coming up.')
    expect(attentionDetail(5)).toBe('Their labelled dates have passed or are coming up.')
    expect(attentionDetail(0, { soonMaxDays: 1 })).toBe(
      'No labelled dates have passed or fall within the next 1 day.',
    )
    for (const n of [0, 1, 5]) {
      expect(attentionDetail(n)).not.toMatch(/expire|use by|best before|safe/i)
    }
  })

  it('says how many items have no date, singular and plural', () => {
    expect(undatedNote(1)).toBe('1 item has no date recorded, so it isn’t included here.')
    expect(undatedNote(3)).toBe('3 items have no date recorded, so they aren’t included here.')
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
