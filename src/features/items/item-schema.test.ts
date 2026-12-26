import { describe, expect, it } from 'vitest'
import { NEXT_STEP } from '@/lib/expiry'
import {
  EMPTY_ITEM_FORM,
  isPlausibleDate,
  isUuid,
  itemFormSchema,
  PRICE_MAX,
  toFormValues,
  toItemPayload,
  type ItemFormValues,
} from './item-schema'

const valid: ItemFormValues = {
  ...EMPTY_ITEM_FORM,
  name: '  Fresh   spinach ',
  categoryId: '7f1e7b1c-0000-4000-8000-000000000001',
  quantity: '1',
  unit: 'bag',
  storage: 'fridge',
  dateType: 'best_before',
  date: '2026-12-10',
}

/** A stored row without its price, for prefill round trips. */
const toFormValuesBase = {
  name: 'Oats',
  category_id: '7f1e7b1c-0000-4000-8000-000000000001',
  quantity: 1,
  unit: 'kg',
  storage: 'pantry' as const,
  date_type: null,
  date: null,
}

function errors(values: ItemFormValues) {
  const result = itemFormSchema.safeParse(values)
  if (result.success) return {}
  return Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]))
}

describe('itemFormSchema', () => {
  it('accepts a complete item', () => {
    expect(errors(valid)).toEqual({})
  })

  it('reports every missing required field on an empty form', () => {
    expect(errors({ ...EMPTY_ITEM_FORM, quantity: '' })).toEqual({
      name: 'Enter the item’s name',
      categoryId: 'Choose a category',
      quantity: 'Enter a quantity',
      dateType: 'Choose the type of date on the label',
    })
  })

  it('reports a missing date together with other errors, not after them', () => {
    expect(errors({ ...EMPTY_ITEM_FORM, quantity: '0', dateType: 'expiry' })).toMatchObject({
      name: 'Enter the item’s name',
      quantity: 'Quantity must be more than 0',
      date: 'Enter the date on the label',
    })
  })

  it('rejects blank and over-long names', () => {
    expect(errors({ ...valid, name: '   ' }).name).toBe('Enter the item’s name')
    expect(errors({ ...valid, name: 'x'.repeat(121) }).name).toMatch(/under 120/)
  })

  it.each([
    ['0', 'Quantity must be more than 0'],
    ['-1', 'Use a number, e.g. 1 or 0.5'],
    ['abc', 'Use a number, e.g. 1 or 0.5'],
    ['1.234', 'Use a number, e.g. 1 or 0.5'],
    ['100000', 'That quantity is too large'],
  ])('rejects quantity %s', (quantity, message) => {
    expect(errors({ ...valid, quantity }).quantity).toBe(message)
  })

  it('accepts decimal quantities up to 2 places', () => {
    expect(errors({ ...valid, quantity: '0.5' })).toEqual({})
    expect(errors({ ...valid, quantity: '1.25' })).toEqual({})
  })

  it('requires a date unless "No date" is chosen', () => {
    expect(errors({ ...valid, date: '' }).date).toBe('Enter the date on the label')
    expect(errors({ ...valid, dateType: 'none', date: '' })).toEqual({})
  })

  it('rejects impossible dates', () => {
    expect(errors({ ...valid, date: '2026-02-30' }).date).toBe('Enter a real date')
  })

  it('allows a date that has already passed (the label is what it is)', () => {
    expect(errors({ ...valid, date: '2020-01-01' })).toEqual({})
  })
})

describe('isPlausibleDate', () => {
  it.each([
    ['2026-12-06', true],
    ['2024-02-29', true],
    ['2026-02-29', false],
    ['0202-01-01', false],
    ['2026-13-01', false],
    ['06/12/2026', false],
    ['', false],
  ])('%s -> %s', (iso, expected) => {
    expect(isPlausibleDate(iso)).toBe(expected)
  })
})

describe('toItemPayload', () => {
  it('normalises the name and converts the quantity', () => {
    expect(toItemPayload(itemFormSchema.parse(valid))).toEqual({
      name: 'Fresh spinach',
      category_id: valid.categoryId,
      quantity: 1,
      unit: 'bag',
      storage: 'fridge',
      date_type: 'best_before',
      date: '2026-12-10',
      purchase_price: null,
    })
  })

  it('stores "No date" as null date and null date type, even if a date was typed', () => {
    const payload = toItemPayload(
      itemFormSchema.parse({ ...valid, dateType: 'none', date: '2026-12-10' }),
    )
    expect(payload.date).toBeNull()
    expect(payload.date_type).toBeNull()
  })

  it('keeps the three date types distinct', () => {
    for (const dateType of ['use_by', 'best_before', 'expiry'] as const) {
      expect(toItemPayload(itemFormSchema.parse({ ...valid, dateType })).date_type).toBe(dateType)
    }
  })
})

describe('toFormValues', () => {
  it('round-trips a stored item, mapping a missing date to "No date"', () => {
    const row = {
      name: 'Oats',
      category_id: null,
      quantity: 1.5,
      unit: 'kg',
      storage: 'pantry' as const,
      date_type: null,
      date: null,
      purchase_price: null,
    }
    expect(toFormValues(row)).toEqual({
      name: 'Oats',
      categoryId: '',
      quantity: '1.5',
      unit: 'kg',
      storage: 'pantry',
      dateType: 'none',
      date: '',
      purchasePrice: '',
    })
  })
})

describe('purchase price (optional, KWD)', () => {
  const priceError = (purchasePrice: string) => errors({ ...valid, purchasePrice }).purchasePrice
  const stored = (purchasePrice: string) =>
    toItemPayload(itemFormSchema.parse({ ...valid, purchasePrice })).purchase_price

  it('starts empty on the add form', () => {
    expect(EMPTY_ITEM_FORM.purchasePrice).toBe('')
  })

  it.each(['', '   '])('treats %j as no recorded price (stored as null)', (raw) => {
    expect(priceError(raw)).toBeUndefined()
    expect(stored(raw)).toBeNull()
  })

  it.each([
    ['0', 0],
    ['2', 2],
    ['2.5', 2.5],
    ['2.500', 2.5],
    ['0.125', 0.125],
    [' 1.250 ', 1.25],
    ['9999999.999', PRICE_MAX],
  ])('accepts %j and stores %d', (raw, value) => {
    expect(priceError(raw)).toBeUndefined()
    expect(stored(raw)).toBe(value)
  })

  it.each([
    ['-1', 'Price can’t be negative'],
    ['-0.5', 'Price can’t be negative'],
    ['2.5000', 'Use up to 3 decimal places, e.g. 2.500'],
    ['0.1234', 'Use up to 3 decimal places, e.g. 2.500'],
    ['abc', 'Use an amount in KWD, e.g. 2.500'],
    ['2,500', 'Use an amount in KWD, e.g. 2.500'],
    ['2.', 'Use an amount in KWD, e.g. 2.500'],
    ['.5', 'Use an amount in KWD, e.g. 2.500'],
    ['1e3', 'Use an amount in KWD, e.g. 2.500'],
    ['KWD 2', 'Use an amount in KWD, e.g. 2.500'],
    ['10000000', 'That price is too large'],
    ['9999999.9991', 'Use up to 3 decimal places, e.g. 2.500'],
  ])('rejects %j', (raw, message) => {
    expect(priceError(raw)).toBe(message)
  })

  it('reports a bad price together with other errors, not instead of them', () => {
    expect(errors({ ...EMPTY_ITEM_FORM, purchasePrice: '-1' })).toMatchObject({
      name: 'Enter the item’s name',
      dateType: 'Choose the type of date on the label',
      purchasePrice: 'Price can’t be negative',
    })
  })

  it('leaves the other fields’ rules unchanged', () => {
    expect(errors({ ...valid, purchasePrice: '2.500' })).toEqual({})
    expect(errors({ ...valid, purchasePrice: '2.500', quantity: '0' })).toEqual({
      quantity: 'Quantity must be more than 0',
    })
  })

  it('prefills a stored price with 3 decimals and saves it back unchanged', () => {
    const row = {
      name: 'Saffron',
      category_id: valid.categoryId,
      quantity: 1,
      unit: 'jar',
      storage: 'pantry' as const,
      date_type: 'best_before' as const,
      date: '2027-03-01',
      purchase_price: 2.5,
    }
    const form = toFormValues(row)
    expect(form.purchasePrice).toBe('2.500')
    expect(toItemPayload(itemFormSchema.parse(form))).toEqual({
      name: 'Saffron',
      category_id: valid.categoryId,
      quantity: 1,
      unit: 'jar',
      storage: 'pantry',
      date_type: 'best_before',
      date: '2027-03-01',
      purchase_price: 2.5,
    })
  })

  it.each([0, 0.125, 1.005, 12.3, PRICE_MAX])('round-trips a stored %d exactly', (price) => {
    const form = toFormValues({ ...toFormValuesBase, purchase_price: price })
    expect(toItemPayload(itemFormSchema.parse(form)).purchase_price).toBe(price)
  })

  it('round-trips "no price recorded" as null, so editing never invents a price', () => {
    const form = toFormValues({ ...toFormValuesBase, purchase_price: null })
    expect(form.purchasePrice).toBe('')
    expect(toItemPayload(itemFormSchema.parse(form)).purchase_price).toBeNull()
  })

  it.each([
    ['0.450', '0.450', 0.45],
    ['2.5', '2.500', 2.5],
    ['0', '0.000', 0],
  ])(
    'prefills a price stored as the string %j and saves it back as a number',
    (raw, shown, value) => {
      // The generated type says number, but numeric(10, 3) may arrive as a string.
      const row = { ...toFormValuesBase, purchase_price: raw as unknown as number }
      const form = toFormValues(row)
      expect(form.purchasePrice).toBe(shown)
      expect(toItemPayload(itemFormSchema.parse(form)).purchase_price).toBe(value)
    },
  )

  it('clearing the price on edit stores null', () => {
    const form = { ...toFormValues({ ...toFormValuesBase, purchase_price: 3 }), purchasePrice: '' }
    expect(toItemPayload(itemFormSchema.parse(form)).purchase_price).toBeNull()
  })
})

describe('isUuid', () => {
  it('accepts UUIDs only', () => {
    expect(isUuid('7f1e7b1c-0000-4000-8000-000000000001')).toBe(true)
    expect(isUuid('not-an-id')).toBe(false)
    expect(isUuid(undefined)).toBe(false)
  })
})

describe('NEXT_STEP wording', () => {
  it('never makes a safety claim', () => {
    for (const text of Object.values(NEXT_STEP)) {
      expect(text).not.toMatch(/\b(safe|unsafe|spoil|spoiled|bad|eat)\b/i)
    }
  })
})
