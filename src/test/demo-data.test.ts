import { describe, expect, it } from 'vitest'
import { formatKWD } from '@/lib/format'
import {
  DEMO_ACCOUNT,
  DEMO_ACTIVE,
  demoCredentials,
  DEMO_HISTORY,
  DEMO_SHOPPING,
  type HistoryItem,
} from '../../scripts/demo-data.ts'

// The demo totals the walkthrough relies on. A change here changes the demo: update on purpose.
const total = (prices: (number | null)[]) => prices.reduce<number>((t, p) => t + (p ?? 0), 0)
const outcome = (o: HistoryItem[4]) => DEMO_HISTORY.filter((r) => r[4] === o)

describe('demo data (scripts/demo-data.ts)', () => {
  it('has 18 active items worth KWD 16.410', () => {
    expect(DEMO_ACTIVE).toHaveLength(18)
    expect(formatKWD(total(DEMO_ACTIVE.map((r) => r[7])))).toBe(formatKWD(16.41))
  })

  it('splits the active items 9 fridge, 2 freezer, 7 pantry (the E2E filters read these)', () => {
    const count = (s: string) => DEMO_ACTIVE.filter((r) => r[4] === s).length
    expect([count('fridge'), count('freezer'), count('pantry')]).toEqual([9, 2, 7])
  })

  it('signs in as demo@loop.test unless the environment says otherwise', () => {
    expect(demoCredentials({})).toEqual({
      email: DEMO_ACCOUNT.email,
      password: DEMO_ACCOUNT.password,
    })
    expect(demoCredentials({ DEMO_EMAIL: '', DEMO_PASSWORD: '' }).email).toBe('demo@loop.test')
    expect(demoCredentials({ DEMO_EMAIL: 'a@b.test', DEMO_PASSWORD: 'pw' })).toEqual({
      email: 'a@b.test',
      password: 'pw',
    })
  })

  it('has 25 used items worth KWD 21.000 and 10 discarded worth KWD 3.950', () => {
    expect(outcome('used')).toHaveLength(25)
    expect(formatKWD(total(outcome('used').map((r) => r[3])))).toBe(formatKWD(21))
    expect(outcome('discarded')).toHaveLength(10)
    expect(formatKWD(total(outcome('discarded').map((r) => r[3])))).toBe(formatKWD(3.95))
  })

  it('has 5 shopping entries, 1 ticked', () => {
    expect(DEMO_SHOPPING).toHaveLength(5)
    expect(DEMO_SHOPPING.filter((r) => r[2])).toHaveLength(1)
  })

  it('uses only real day offsets and positive prices', () => {
    for (const [name, , quantity, , , dateType, offset, price, added] of DEMO_ACTIVE) {
      expect(quantity, name).toBeGreaterThan(0)
      expect(dateType === null, name).toBe(offset === null)
      expect(price === null || price > 0, name).toBe(true)
      expect(Number.isInteger(added) && added >= 0, name).toBe(true)
    }
    for (const [name, , , price, , ago] of DEMO_HISTORY) {
      expect(price, name).toBeGreaterThan(0)
      expect(Number.isInteger(ago) && ago > 0, name).toBe(true)
    }
  })
})
