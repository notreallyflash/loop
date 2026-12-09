import { describe, expect, it } from 'vitest'
import { shoppingErrorMessage } from './errors'

describe('shoppingErrorMessage', () => {
  it.each(['42501', 'PGRST116'])(
    'explains a refused add (%s) as an add, not a missing entry',
    (code) => {
      const message = shoppingErrorMessage({ code }, 'add')
      expect(message).toBe(
        'We couldn’t add this: you no longer have access to this list. Reload and try again.',
      )
      expect(message).not.toContain('no longer on your list')
    },
  )

  it.each(['42501', 'PGRST116'])('explains a refused change (%s) as a missing entry', (code) => {
    expect(shoppingErrorMessage({ code }, 'change')).toBe(
      'That entry is no longer on your list. Reload and try again.',
    )
    expect(shoppingErrorMessage({ code })).toBe(shoppingErrorMessage({ code }, 'change'))
  })

  it.each(['add', 'change'] as const)('rejected input when trying to %s', (action) => {
    expect(shoppingErrorMessage({ code: '23514' }, action)).toBe(
      'That entry wasn’t accepted. Check the name and try again.',
    )
  })

  it.each(['add', 'change'] as const)('lost connection when trying to %s', (action) => {
    expect(shoppingErrorMessage(new TypeError('Failed to fetch'), action)).toBe(
      'We couldn’t reach LOOP. Check your connection and try again.',
    )
  })

  it('falls back to a plain message for anything else, never the raw error', () => {
    const raw = { code: 'XX000', message: 'internal: relation exploded' }
    expect(shoppingErrorMessage(raw, 'add')).toBe(
      'We couldn’t add this to your list. Please try again.',
    )
    expect(shoppingErrorMessage(raw, 'change')).toBe(
      'We couldn’t update your list. Please try again.',
    )
  })
})
