import { describe, expect, it } from 'vitest'
import { backTarget, withoutNotice } from './navigation'

describe('withoutNotice', () => {
  it('drops the one-time notice but keeps where the person came from', () => {
    expect(withoutNotice({ from: '/inventory?sort=name', notice: 'saved' })).toEqual({
      from: '/inventory?sort=name',
    })
    expect(withoutNotice({ notice: 'added' })).toEqual({})
  })
  it('leaves state without a notice as it is', () => {
    expect(withoutNotice({ from: '/' })).toEqual({ from: '/' })
    expect(withoutNotice(null)).toBeNull()
  })
})

describe('backTarget', () => {
  it('returns to Today when opened from Today', () => {
    expect(backTarget({ from: '/' })).toEqual({ to: '/', label: 'Today' })
  })
  it('returns to Reminders or Insights when opened from there', () => {
    expect(backTarget({ from: '/reminders' })).toEqual({ to: '/reminders', label: 'Reminders' })
    expect(backTarget({ from: '/insights' })).toEqual({ to: '/insights', label: 'Insights' })
    expect(backTarget({ from: '/reminders/x' })).toEqual({ to: '/inventory', label: 'Inventory' })
  })
  it('keeps Inventory filters', () => {
    expect(backTarget({ from: '/inventory?storage=fridge' })).toEqual({
      to: '/inventory?storage=fridge',
      label: 'Inventory',
    })
  })
  it('falls back to Inventory, and ignores other or external paths', () => {
    expect(backTarget(null)).toEqual({ to: '/inventory', label: 'Inventory' })
    expect(backTarget({ from: '//evil.example' })).toEqual({ to: '/inventory', label: 'Inventory' })
  })
})
