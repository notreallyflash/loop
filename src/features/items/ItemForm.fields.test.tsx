import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { SelectField } from '@/components/ui/SelectField'
import { TextField } from '@/components/ui/TextField'
import { DEFAULT_QUERY, filterAndSortItems } from '@/features/inventory/filter'
import { EMPTY_ITEM_FORM } from './item-schema'
import { ItemForm } from './ItemForm'
import { itemRow } from './test-support'
import { withUrgencyByRank } from './urgency'

/*
 * Field behaviour with categories already loaded: date-type help, the "No date" note and invalid
 * borders. Kept apart from ItemForm.test.tsx, which mocks Supabase instead of `./api` so it can
 * render the real EditItemPage and load categories late; one file can't hold both mocks.
 */
vi.mock('./api', () => ({
  useCategories: () => ({
    data: [{ id: 'c1', name: 'Dairy' }],
    isPending: false,
    isError: false,
  }),
}))

/*
 * `ring-transparent` comes after `ring-danger-ink` in the generated CSS, so a field with both
 * shows no border at all. jsdom applies no CSS: these check a field never has both.
 */
const expectErrorBorder = (field: HTMLElement) => {
  expect(field).toHaveAttribute('aria-invalid', 'true')
  expect(field).toHaveClass('ring-1', 'ring-danger-ink')
  expect(field).not.toHaveClass('ring-transparent')
}
const expectNormalBorder = (field: HTMLElement) => {
  expect(field).not.toHaveAttribute('aria-invalid')
  expect(field).toHaveClass('ring-1', 'ring-transparent')
  expect(field).not.toHaveClass('ring-danger-ink')
}

const renderForm = () => {
  const onSubmit = vi.fn(async () => {})
  render(
    <MemoryRouter>
      <ItemForm
        defaultValues={EMPTY_ITEM_FORM}
        submitLabel="Save"
        cancelTo="/inventory"
        onSubmit={onSubmit}
      />
    </MemoryRouter>,
  )
  return onSubmit
}

describe('date-type help', () => {
  // The approved wording, spelled out so a change to it is deliberate.
  const HELP = {
    'Use by': 'Enter the use-by date shown on the packaging.',
    'Best before': 'Enter the best-before date. It indicates the manufacturer’s quality guidance.',
    'Expiry date': 'Enter the expiry date shown on the label.',
  }
  const group = () => screen.getByRole('group', { name: /^Date type/ })
  const choose = (label: string) => fireEvent.click(screen.getByLabelText(label))
  const shown = () => Object.values(HELP).filter((text) => screen.queryByText(text))

  it('shows none until a type is chosen', () => {
    renderForm()
    expect(shown()).toEqual([])
  })

  it.each(Object.entries(HELP))('explains "%s" under the buttons', (label, text) => {
    renderForm()
    choose(label)
    expect(shown()).toEqual([text])
    expect(group()).toHaveAccessibleDescription(text)
  })

  it('follows the choice: one line at a time, and none for "No date"', () => {
    renderForm()
    for (const [label, text] of [...Object.entries(HELP), ...Object.entries(HELP).reverse()]) {
      choose(label)
      expect(shown()).toEqual([text])
    }
    choose('No date')
    expect(shown()).toEqual([])
    choose('Best before')
    expect(shown()).toEqual([HELP['Best before']])
  })

  it('replaces the "choose a type" error once one is chosen', async () => {
    renderForm()
    fireEvent.click(screen.getByText('Save'))
    expect(await screen.findByText('Choose the type of date on the label')).toBeInTheDocument()
    choose('Use by')
    await waitFor(() => expect(shown()).toEqual([HELP['Use by']]))
    expect(screen.queryByText('Choose the type of date on the label')).not.toBeInTheDocument()
  })
})

describe('"No date" note', () => {
  it('describes the inventory’s default order', () => {
    renderForm()
    fireEvent.click(screen.getByLabelText('No date'))
    expect(
      screen.getByText(
        'It will show as “No date recorded”. Your inventory lists recently added items first.',
      ),
    ).toBeInTheDocument()

    // What the note says: a new undated item comes before an older dated one.
    const rows = [
      itemRow('Milk', 'use_by', '2026-12-10', { added_at: '2026-12-01T10:00:00Z' }),
      itemRow('Rice', null, null, { added_at: '2026-12-09T10:00:00Z' }),
    ]
    const items = withUrgencyByRank(rows, new Date(2026, 11, 10))
    expect(filterAndSortItems(items, DEFAULT_QUERY).map((i) => i.name)).toEqual(['Rice', 'Milk'])
  })
})

describe('invalid field borders', () => {
  it('shared text and select fields show one only when invalid', () => {
    const { rerender } = render(
      <>
        <TextField label="Text" />
        <SelectField label="Select" options={[]} />
      </>,
    )
    expectNormalBorder(screen.getByLabelText('Text'))
    expectNormalBorder(screen.getByLabelText('Select'))
    rerender(
      <>
        <TextField label="Text" error="Wrong" />
        <SelectField label="Select" options={[]} error="Wrong" />
      </>,
    )
    expectErrorBorder(screen.getByLabelText('Text'))
    expectErrorBorder(screen.getByLabelText('Select'))
  })

  it('the item form marks every invalid field, and clears each once fixed', async () => {
    const onSubmit = renderForm()
    const name = screen.getByLabelText(/^Item name/)
    const category = screen.getByLabelText(/^Category/)
    expectNormalBorder(name)
    expectNormalBorder(category)
    expectNormalBorder(screen.getByLabelText(/^Date$/))

    fireEvent.click(screen.getByLabelText('Use by'))
    fireEvent.click(screen.getByText('Save'))
    await screen.findByText('Enter the item’s name')
    expectErrorBorder(name)
    expectErrorBorder(category)
    expectErrorBorder(screen.getByLabelText(/^Date \*$/))
    expectNormalBorder(screen.getByLabelText(/^Quantity/))

    fireEvent.change(name, { target: { value: 'Milk' } })
    await waitFor(() => expectNormalBorder(name))
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
