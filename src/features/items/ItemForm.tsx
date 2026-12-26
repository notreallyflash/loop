import { zodResolver } from '@hookform/resolvers/zod'
import clsx from 'clsx'
import { useRef } from 'react'
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form'
import { Icon } from '@/components/icons/Icon'
import { Button, ButtonLink } from '@/components/ui/Button'
import { ChoiceGroup } from '@/components/ui/ChoiceGroup'
import { Notice } from '@/components/ui/Notice'
import { SelectField } from '@/components/ui/SelectField'
import { TextField } from '@/components/ui/TextField'
import { DATE_TYPE_HELP, describeDate, getUrgency, type DateType } from '@/lib/expiry'
import { useCategories } from './api'
import {
  DATE_CHOICES,
  NAME_MAX,
  STORAGE_OPTIONS,
  UNITS,
  itemFormSchema,
  toItemPayload,
  type ItemFormValues,
  type ItemPayload,
} from './item-schema'

type ItemFormProps = {
  defaultValues: ItemFormValues
  submitLabel: string
  cancelTo: string
  /** Router state for the Cancel link (keeps the details screen's back target). */
  cancelState?: unknown
  onSubmit: (payload: ItemPayload) => Promise<unknown>
  /** Message from a failed save, shown above the actions. */
  submitError?: string
}

/**
 * Add / edit form — UI-03 layout: "Item information" (name, category,
 * quantity) then "Storage & dates", ending with the optional purchase price
 * (UI-03 v2, after Date as in WF-03). Two columns of sections on desktop.
 */
export function ItemForm({
  defaultValues,
  submitLabel,
  cancelTo,
  cancelState,
  onSubmit,
  submitError,
}: ItemFormProps) {
  const categories = useCategories()
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ItemFormValues>({
    defaultValues,
    // Form state allows an empty date type (nothing chosen yet); the schema rejects it.
    resolver: zodResolver(itemFormSchema) as unknown as Resolver<ItemFormValues>,
    // Validate on submit, then live as fields change. Not on blur: a message
    // appearing on blur shifts the layout under a tap on Save (mobile).
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  })

  const categoryOptions = (categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))

  const [dateType, date] = useWatch({ control, name: ['dateType', 'date'] })
  const hasDate = dateType !== '' && dateType !== 'none'

  // Keep a legacy unit (e.g. from seed or import) selectable when editing.
  const unitOptions = [
    ...UNITS,
    ...(UNITS.includes(defaultValues.unit as never) ? [] : [defaultValues.unit]),
  ]

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) =>
        onSubmit(toItemPayload(itemFormSchema.parse(values))).catch(() => {
          // The page shows `submitError`; values stay in the form for a retry.
        }),
      )}
      className="flex flex-col gap-8"
    >
      <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
        <section aria-labelledby="item-info" className="flex flex-col gap-4">
          <h2 id="item-info" className="font-display text-h3 font-bold text-charcoal">
            Item information
          </h2>
          <TextField
            label="Item name"
            required
            placeholder="e.g. Fresh spinach"
            autoComplete="off"
            maxLength={NAME_MAX}
            error={errors.name?.message}
            {...register('name')}
          />
          <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-2.5">
            {/*
              Controlled, unlike the other selects: the options arrive after the form is on
              screen, and an uncontrolled select given its value before its options exist falls
              back to the first one when they appear. A category that is not in the list shows
              the placeholder, never another category.
            */}
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => (
                <SelectField
                  label="Category"
                  required
                  placeholder={categories.isPending ? 'Loading…' : 'Choose…'}
                  disabled={!categories.data}
                  options={categoryOptions}
                  error={
                    errors.categoryId?.message ??
                    (categories.isError ? 'Categories didn’t load. Reload the page.' : undefined)
                  }
                  {...field}
                  value={categoryOptions.some((o) => o.value === field.value) ? field.value : ''}
                />
              )}
            />
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <TextField
                label="Quantity"
                required
                inputMode="decimal"
                autoComplete="off"
                error={errors.quantity?.message}
                {...register('quantity')}
              />
              <SelectField
                label="Unit"
                options={unitOptions.map((u) => ({ value: u, label: u }))}
                error={errors.unit?.message}
                {...register('unit')}
              />
            </div>
          </div>
        </section>

        <hr className="border-line lg:hidden" />

        <section aria-labelledby="storage-dates" className="flex flex-col gap-4">
          <h2 id="storage-dates" className="font-display text-h3 font-bold text-charcoal">
            Storage &amp; dates
          </h2>
          <SelectField
            label="Storage"
            required
            options={STORAGE_OPTIONS}
            error={errors.storage?.message}
            {...register('storage')}
          />
          <Controller
            control={control}
            name="dateType"
            render={({ field }) => (
              <ChoiceGroup
                ref={field.ref}
                label="Date type"
                required
                name={field.name}
                value={field.value}
                options={DATE_CHOICES}
                onChange={field.onChange}
                error={errors.dateType?.message}
                hint={
                  field.value === '' || field.value === 'none'
                    ? undefined
                    : DATE_TYPE_HELP[field.value]
                }
              />
            )}
          />
          {dateType === 'none' ? (
            <p className="rounded-(--radius-field) bg-sage px-4 py-3 text-xs text-charcoal">
              It will show as “No date recorded”. Your inventory lists recently added items first.
            </p>
          ) : (
            <DateField
              disabled={!hasDate}
              error={errors.date?.message}
              preview={
                hasDate && date && !errors.date
                  ? previewText(dateType as DateType, date)
                  : undefined
              }
              {...register('date')}
            />
          )}
          <TextField
            label="Purchase price (KWD, optional)"
            placeholder="e.g. 2.500"
            hint="Total paid for this item"
            inputMode="decimal"
            autoComplete="off"
            error={errors.purchasePrice?.message}
            {...register('purchasePrice')}
          />
        </section>
      </div>

      {submitError && <Notice tone="error">{submitError}</Notice>}

      <div className="flex flex-col gap-2.5 lg:flex-row-reverse lg:justify-start">
        <Button type="submit" block loading={isSubmitting} className="lg:w-auto lg:min-w-56">
          {submitLabel}
        </Button>
        <ButtonLink to={cancelTo} state={cancelState} variant="ghost" block className="lg:w-auto">
          Cancel
        </ButtonLink>
      </div>
    </form>
  )
}

function previewText(dateType: DateType, iso: string): string | undefined {
  try {
    const urgency = getUrgency(iso)
    const text = describeDate(dateType, iso)
    return urgency === 'passed' ? `${text}. You can still add it.` : text
  } catch {
    return undefined
  }
}

type DateFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  error?: string
  preview?: string
}

/** UI-03 date field: native date input (keyboard + picker) with the Figma calendar icon. */
function DateField({
  error,
  preview,
  disabled,
  ref,
  ...rest
}: DateFieldProps & {
  ref?: React.Ref<HTMLInputElement>
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const describedBy = error ? 'item-date-error' : preview ? 'item-date-preview' : undefined

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="item-date" className="text-xs font-semibold text-charcoal">
        Date{!disabled && <span aria-hidden> *</span>}
      </label>
      <div className="relative">
        <input
          id="item-date"
          type="date"
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          min="2000-01-01"
          max="2100-12-31"
          className={clsx(
            'h-[41px] w-full rounded-(--radius-field) bg-white ps-4 pe-12 text-sm font-medium text-charcoal',
            'ring-1 disabled:opacity-60',
            '[&::-webkit-calendar-picker-indicator]:hidden',
            error ? 'ring-danger-ink' : 'ring-transparent',
          )}
          ref={(el) => {
            inputRef.current = el
            if (typeof ref === 'function') ref(el)
            else if (ref) ref.current = el
          }}
          {...rest}
        />
        <button
          type="button"
          aria-label="Open calendar"
          disabled={disabled}
          onClick={() => inputRef.current?.showPicker?.()}
          className="absolute end-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-charcoal hover:bg-sage disabled:opacity-40"
        >
          <Icon name="calendar" size={22} />
        </button>
      </div>
      {error ? (
        <p id="item-date-error" className="text-xs font-medium text-danger-ink">
          {error}
        </p>
      ) : disabled ? (
        <p className="text-xs text-muted">Choose a date type first.</p>
      ) : preview ? (
        <p id="item-date-preview" className="text-xs text-muted">
          {preview}
        </p>
      ) : null}
    </div>
  )
}
