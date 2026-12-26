import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EditItemPage } from './EditItemPage'
import { EMPTY_ITEM_FORM, type ItemPayload } from './item-schema'
import { ItemForm } from './ItemForm'
import { db, itemRow, renderAt } from './test-support'

vi.mock('@/lib/supabase', async () => (await import('./test-support')).supabaseMock())

/*
 * The recording Supabase stand-in answers every list query from `db.rows`, the category list
 * included. So each fixture's `category_id` is its own row id: the Category select then offers
 * the item itself as an option, and the prefilled category is valid.
 */
const priced = (status: 'active' | 'used' = 'active') => {
  const row = itemRow('Saffron', 'best_before', '2027-03-01', { purchase_price: 2.5, status })
  return { ...row, category_id: row.id }
}

const priceField = () => screen.getByLabelText('Purchase price (KWD, optional)')

beforeEach(() => {
  db.rows = []
  db.calls = []
})

function renderAddForm(onSubmit = vi.fn(async (_payload: ItemPayload) => {})) {
  const item = priced()
  db.rows = [item]
  renderAt(
    <ItemForm
      defaultValues={EMPTY_ITEM_FORM}
      submitLabel="Save to inventory"
      cancelTo="/inventory"
      onSubmit={onSubmit}
    />,
    '/items/new',
  )
  return { onSubmit, categoryId: item.id }
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Item name/), 'Labneh')
  await waitFor(() => expect(screen.getByLabelText(/^Category/)).toBeEnabled())
  await user.selectOptions(screen.getByLabelText(/^Category/), 'Saffron')
  await user.click(screen.getByRole('radio', { name: 'No date' }))
}

describe('ItemForm: purchase price (UI-03 v2)', () => {
  it('shows the optional price field after Date, with its placeholder and helper text', () => {
    renderAddForm()
    const field = priceField()
    expect(field).toHaveValue('')
    expect(field).toHaveAttribute('placeholder', 'e.g. 2.500')
    expect(field).toHaveAttribute('inputmode', 'decimal')
    expect(field).not.toBeRequired()
    expect(field).toHaveAccessibleDescription('Total paid for this item')
    // No asterisk: the label says "optional" instead.
    expect((field as HTMLInputElement).labels?.[0]?.textContent).toBe(
      'Purchase price (KWD, optional)',
    )

    // Placed after the Date field, as the last field of "Storage & dates".
    const date = screen.getByLabelText(/^Date\b/, { selector: 'input[type=date]' })
    expect(date.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(field.closest('section')).toBe(date.closest('section'))
  })

  it('keeps the existing Quantity and Unit fields', () => {
    renderAddForm()
    expect(screen.getByLabelText(/^Quantity/)).toHaveValue('1')
    expect(screen.getByLabelText(/^Unit/)).toHaveValue('piece')
  })

  it('saves a new item with no price as null', async () => {
    const user = userEvent.setup()
    const { onSubmit, categoryId } = renderAddForm()
    await fillRequired(user)
    await user.click(screen.getByRole('button', { name: 'Save to inventory' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]![0]).toEqual({
      name: 'Labneh',
      category_id: categoryId,
      quantity: 1,
      unit: 'piece',
      storage: 'fridge',
      date_type: null,
      date: null,
      purchase_price: null,
    })
  })

  it('saves a new item with a three-decimal price', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderAddForm()
    await fillRequired(user)
    await user.type(priceField(), '2.750')
    await user.click(screen.getByRole('button', { name: 'Save to inventory' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ purchase_price: 2.75 })
  })

  it('blocks saving an invalid price and explains why', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderAddForm()
    await fillRequired(user)
    await user.type(priceField(), '2.5001')
    await user.click(screen.getByRole('button', { name: 'Save to inventory' }))

    expect(await screen.findByText('Use up to 3 decimal places, e.g. 2.500')).toBeInTheDocument()
    expect(priceField()).toHaveAttribute('aria-invalid', 'true')
    expect(priceField()).toHaveAccessibleDescription('Use up to 3 decimal places, e.g. 2.500')
    expect(onSubmit).not.toHaveBeenCalled()

    // Fixing it clears the message and the save goes through.
    await user.clear(priceField())
    await user.type(priceField(), '0')
    await user.click(screen.getByRole('button', { name: 'Save to inventory' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ purchase_price: 0 })
  })
})

describe('EditItemPage: purchase price', () => {
  const updateCall = () => db.calls.find((c) => c.some((step) => step.startsWith('update(')))

  it('prefills the stored price and saves it back unchanged', async () => {
    const user = userEvent.setup()
    const item = priced()
    db.rows = [item]
    renderAt(<EditItemPage />, `/items/${item.id}/edit`, '/items/:id/edit')

    expect(await screen.findByLabelText('Purchase price (KWD, optional)')).toHaveValue('2.500')
    await waitFor(() => expect(screen.getByLabelText(/^Category/)).toHaveValue(item.id))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(updateCall()).toBeDefined())
    const call = updateCall()!
    const payload = JSON.parse(call.find((s) => s.startsWith('update('))!.slice(7, -1))
    expect(payload).toEqual({
      name: 'Saffron',
      category_id: item.id,
      quantity: 1,
      unit: 'piece',
      storage: 'fridge',
      date_type: 'best_before',
      date: '2027-03-01',
      purchase_price: 2.5,
    })
    // Still limited to active items: an item closed meanwhile is not changed.
    expect(call).toContain(`eq("status", "active")`)
  })

  it('saves a changed price and stores a cleared price as null', async () => {
    const user = userEvent.setup()
    const item = priced()
    db.rows = [item]
    renderAt(<EditItemPage />, `/items/${item.id}/edit`, '/items/:id/edit')

    const field = await screen.findByLabelText('Purchase price (KWD, optional)')
    await waitFor(() => expect(screen.getByLabelText(/^Category/)).toHaveValue(item.id))
    await user.clear(field)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(updateCall()).toBeDefined())
    const update = updateCall()!.find((s) => s.startsWith('update('))!
    expect(JSON.parse(update.slice(7, -1))).toMatchObject({ purchase_price: null })
  })

  it('offers no price correction for a used item: no form, no update', async () => {
    const item = priced('used')
    db.rows = [item]
    renderAt(<EditItemPage />, `/items/${item.id}/edit`, '/items/:id/edit')

    expect(await screen.findByText('This item can’t be edited')).toBeInTheDocument()
    expect(screen.queryByLabelText('Purchase price (KWD, optional)')).not.toBeInTheDocument()
    expect(updateCall()).toBeUndefined()
  })
})

/*
 * Categories load after the form is on screen (their query starts when the form mounts), so the
 * Category select first renders with no options. The stored category is not the first option
 * here, so a select that falls back to its first option when the options arrive is caught.
 */
describe('Category select while categories load', () => {
  const updateCall = () => db.calls.find((c) => c.some((step) => step.startsWith('update(')))
  const updatePayload = () =>
    JSON.parse(
      updateCall()!
        .find((s) => s.startsWith('update('))!
        .slice(7, -1),
    )
  const category = () => screen.getByLabelText(/^Category/) as HTMLSelectElement
  const shownCategory = () => category().selectedOptions[0]?.textContent

  function openEditForm(categoryId?: string) {
    const vegetables = itemRow('Vegetables', null, null)
    const dairy = itemRow('Dairy', null, null)
    const item = {
      ...itemRow('Test Milk', 'expiry', '2026-12-28'),
      category_id: categoryId ?? dairy.id,
    }
    db.rows = [vegetables, dairy, item]
    renderAt(<EditItemPage />, `/items/${item.id}/edit`, '/items/:id/edit')
    return { vegetables, dairy, item }
  }

  it('shows the item’s own category once the categories arrive, not the first option', async () => {
    const { dairy } = openEditForm()

    // The form is up before the categories: there is nothing to choose from yet.
    const select = (await screen.findByLabelText(/^Category/)) as HTMLSelectElement
    expect(select).toBeDisabled()
    expect(screen.queryByRole('option', { name: 'Dairy' })).not.toBeInTheDocument()

    await waitFor(() => expect(category()).toBeEnabled())
    expect(shownCategory()).toBe('Dairy')
    expect(category()).toHaveValue(dairy.id)
  })

  it('saves the stored category when the select is left alone', async () => {
    const user = userEvent.setup()
    const { dairy } = openEditForm()
    await waitFor(() => expect(screen.getByLabelText(/^Category/)).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(updateCall()).toBeDefined())
    expect(updatePayload()).toMatchObject({ category_id: dairy.id })
  })

  it('saves the first category when the user picks it', async () => {
    const user = userEvent.setup()
    const { vegetables } = openEditForm()
    await waitFor(() => expect(screen.getByLabelText(/^Category/)).toBeEnabled())
    await user.selectOptions(category(), 'Vegetables')
    expect(shownCategory()).toBe('Vegetables')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(updateCall()).toBeDefined())
    expect(updatePayload()).toMatchObject({ category_id: vegetables.id })
  })

  it('shows "Choose…" for a category that is not in the list, never the first option', async () => {
    openEditForm('00000000-0000-4000-8000-999999999999')
    await waitFor(() => expect(screen.getByLabelText(/^Category/)).toBeEnabled())
    expect(shownCategory()).toBe('Choose…')
    expect(category()).toHaveValue('')
  })

  it('keeps a new item on "Choose…" after the categories arrive, and requires a choice', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderAddForm()
    await waitFor(() => expect(screen.getByLabelText(/^Category/)).toBeEnabled())
    expect(shownCategory()).toBe('Choose…')

    await user.type(screen.getByLabelText(/^Item name/), 'Labneh')
    await user.click(screen.getByRole('radio', { name: 'No date' }))
    await user.click(screen.getByRole('button', { name: 'Save to inventory' }))
    expect(await screen.findByText('Choose a category')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
