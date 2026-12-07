import { describe, expect, it } from 'vitest'
import { saveErrorMessage } from './errors'

const NO_ACCESS = 'You don’t have access to this item any more. Reload and try again.'
const REJECTED = 'Some details weren’t accepted. Check the fields and try again.'
const OFFLINE = 'We couldn’t reach LOOP. Check your connection and try again.'
const GENERIC = 'We couldn’t save this item. Please try again.'

describe('saveErrorMessage', () => {
  it.each([
    ['42501', 'row-level security denied the write'],
    ['PGRST116', 'the row is no longer visible or matched no row'],
  ])('explains lost access for %s (%s)', (code) => {
    expect(saveErrorMessage({ code, message: 'raw database text' })).toBe(NO_ACCESS)
  })

  it.each([
    ['23514', 'check constraint'],
    ['22P02', 'invalid input syntax'],
    ['22003', 'numeric value out of range'],
  ])('asks to check the fields for %s (%s)', (code) => {
    expect(saveErrorMessage({ code, message: 'raw database text' })).toBe(REJECTED)
  })

  it('reports a connection problem when fetch fails', () => {
    expect(saveErrorMessage(new TypeError('Failed to fetch'))).toBe(OFFLINE)
  })

  it.each([
    ['an unknown database code', { code: '23505', message: 'duplicate key' }],
    ['a plain Error', new Error('boom')],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'something went wrong'],
  ])('falls back to a generic message for %s', (_label, error) => {
    expect(saveErrorMessage(error)).toBe(GENERIC)
  })

  it('never exposes the raw database message', () => {
    const raw = 'new row violates row-level security policy for table "items"'
    for (const code of ['42501', '23514', 'XX000']) {
      expect(saveErrorMessage({ code, message: raw })).not.toContain(raw)
    }
  })
})
