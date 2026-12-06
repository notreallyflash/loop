import { describe, expect, it } from 'vitest'
import { formatAddedAgo, formatDate, formatKWD, formatQuantity, greeting } from './format'

describe('format', () => {
  it('formats KWD with 3 decimals', () => {
    expect(formatKWD(8.5)).toBe('KWD 8.500')
    expect(formatKWD(0.15)).toBe('KWD 0.150')
  })

  it('formats dates like the Figma detail screen', () => {
    expect(formatDate('2026-11-14')).toBe('14 Nov 2026')
  })

  it('formats added-ago badges', () => {
    const now = new Date(2026, 10, 14, 9)
    expect(formatAddedAgo(new Date(2026, 10, 14, 8).toISOString(), now)).toBe('Added today')
    expect(formatAddedAgo(new Date(2026, 10, 12, 20).toISOString(), now)).toBe('Added 2 d ago')
  })

  it('formats quantities', () => {
    expect(formatQuantity(1, 'bag')).toBe('1 bag')
    expect(formatQuantity(1.5, 'kg')).toBe('1.5 kg')
    expect(formatQuantity(2, 'cup')).toBe('2 cups')
    expect(formatQuantity(6, 'piece')).toBe('6 pieces')
    expect(formatQuantity(2, 'box')).toBe('2 boxes')
    expect(formatQuantity(500, 'g')).toBe('500 g')
    expect(formatQuantity(2, 'L')).toBe('2 L')
  })

  it('greets by time of day', () => {
    expect(greeting(new Date(2026, 0, 1, 8))).toBe('Good morning')
    expect(greeting(new Date(2026, 0, 1, 14))).toBe('Good afternoon')
    expect(greeting(new Date(2026, 0, 1, 20))).toBe('Good evening')
  })
})
