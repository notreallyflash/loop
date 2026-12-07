/**
 * Add / edit item form: validation rules and conversion to and from database
 * rows. Pure functions only, so the rules are unit-tested without a browser.
 * The database enforces the same limits (see the items table checks), so a
 * bypassed client still cannot store an invalid row.
 */
import { isValid } from 'date-fns'
import { z } from 'zod'
import { parseLocalDate, type DateType } from '@/lib/expiry'
import type { Database } from '@/types/database'

type ItemsTable = Database['public']['Tables']['items']
export type StorageLocation = Database['public']['Enums']['storage_location']

export const NAME_MAX = 120
export const QUANTITY_MAX = 99_999

/** Units offered in the form, stored singular ("piece"); display pluralises. */
export const UNITS = [
  'piece',
  'pack',
  'bag',
  'box',
  'bottle',
  'can',
  'jar',
  'tub',
  'cup',
  'g',
  'kg',
  'ml',
  'L',
] as const

export const STORAGE_OPTIONS: { value: StorageLocation; label: string }[] = [
  { value: 'fridge', label: 'Fridge' },
  { value: 'freezer', label: 'Freezer' },
  { value: 'pantry', label: 'Pantry' },
]

/** "none" is a form-only choice: the item is stored with no date and no date type. */
export type DateChoice = DateType | 'none'

export const DATE_CHOICES: { value: DateChoice; label: string }[] = [
  { value: 'use_by', label: 'Use by' },
  { value: 'best_before', label: 'Best before' },
  { value: 'expiry', label: 'Expiry date' },
  { value: 'none', label: 'No date' },
]

const QUANTITY_PATTERN = /^\d+(\.\d{1,2})?$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Real calendar date between 2000 and 2100 (rejects 2026-02-30 and typos like 0202). */
export function isPlausibleDate(iso: string): boolean {
  if (!ISO_DATE.test(iso)) return false
  const date = parseLocalDate(iso)
  const [y, m, d] = iso.split('-').map(Number)
  return (
    isValid(date) &&
    date.getFullYear() === y &&
    date.getMonth() === m! - 1 &&
    date.getDate() === d &&
    y! >= 2000 &&
    y! <= 2100
  )
}

export const itemFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Enter the item’s name')
      .max(NAME_MAX, `Keep the name under ${NAME_MAX} characters`),
    categoryId: z.string().min(1, 'Choose a category'),
    quantity: z.string().superRefine((raw, ctx) => {
      const message = quantityProblem(raw.trim())
      if (message) ctx.addIssue({ code: 'custom', message })
    }),
    unit: z.string().min(1, 'Choose a unit').max(20),
    storage: z.enum(['fridge', 'freezer', 'pantry'], { error: 'Choose where it’s stored' }),
    dateType: z.enum(['use_by', 'best_before', 'expiry', 'none'], {
      error: 'Choose the type of date on the label',
    }),
    // Absent while the date input is hidden for "No date".
    date: z.string().catch(''),
  })
  // `when`: run these even while other fields are invalid, so every problem
  // shows on the first submit (Zod skips object checks after field errors by default).
  .refine((v) => !needsDate(v) || !!v.date, {
    path: ['date'],
    message: 'Enter the date on the label',
    when: () => true,
  })
  .refine((v) => !needsDate(v) || !v.date || isPlausibleDate(v.date), {
    path: ['date'],
    message: 'Enter a real date',
    when: () => true,
  })

/**
 * First problem with a quantity, or undefined. One message at a time, and
 * deliberately not a chain of aborting checks: an aborted issue would stop the
 * form-level date checks from running.
 */
function quantityProblem(v: string): string | undefined {
  if (!v) return 'Enter a quantity'
  if (!QUANTITY_PATTERN.test(v)) return 'Use a number, e.g. 1 or 0.5'
  if (Number(v) <= 0) return 'Quantity must be more than 0'
  if (Number(v) > QUANTITY_MAX) return 'That quantity is too large'
  return undefined
}

/** A labelled-date type is chosen (not "No date", not unset), so a date is required. */
function needsDate(v: { dateType?: unknown }): boolean {
  return v.dateType === 'use_by' || v.dateType === 'best_before' || v.dateType === 'expiry'
}

/** Raw form state: every field is a string, as the inputs produce them. */
export type ItemFormValues = {
  name: string
  categoryId: string
  quantity: string
  unit: string
  storage: StorageLocation
  dateType: DateChoice | ''
  date: string
}

export const EMPTY_ITEM_FORM: ItemFormValues = {
  name: '',
  categoryId: '',
  quantity: '1',
  unit: 'piece',
  storage: 'fridge',
  dateType: '',
  date: '',
}

export type ItemPayload = Pick<
  ItemsTable['Insert'],
  'name' | 'category_id' | 'quantity' | 'unit' | 'storage' | 'date_type' | 'date'
>

/** Validated form values -> columns. "No date" stores both date fields as null. */
export function toItemPayload(values: z.output<typeof itemFormSchema>): ItemPayload {
  const hasDate = values.dateType !== 'none'
  return {
    name: values.name.trim().replace(/\s+/g, ' '),
    category_id: values.categoryId,
    quantity: Number(values.quantity),
    unit: values.unit,
    storage: values.storage,
    date_type: hasDate ? (values.dateType as DateType) : null,
    date: hasDate ? values.date : null,
  }
}

/** Existing row -> form values for editing. */
export function toFormValues(
  item: Pick<
    ItemsTable['Row'],
    'name' | 'category_id' | 'quantity' | 'unit' | 'storage' | 'date_type' | 'date'
  >,
): ItemFormValues {
  return {
    name: item.name,
    categoryId: item.category_id ?? '',
    quantity: String(item.quantity),
    unit: item.unit,
    storage: item.storage,
    dateType: item.date_type ?? 'none',
    date: item.date ?? '',
  }
}

/** Accepts only a UUID, so a mistyped URL shows "not found" instead of a server error. */
export function isUuid(value: string | undefined): value is string {
  return !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}
