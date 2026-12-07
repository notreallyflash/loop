import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Controller, useForm } from 'react-hook-form'
import { describe, expect, it } from 'vitest'
import { ChoiceGroup } from './ChoiceGroup'

const OPTIONS = [
  { value: 'use_by', label: 'Use by' },
  { value: 'best_before', label: 'Best before' },
]

/** The same Controller wiring as the item form's date-type field. */
function Harness() {
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<{ dateType: string }>({ defaultValues: { dateType: '' } })
  return (
    <form noValidate onSubmit={handleSubmit(() => {})}>
      <Controller
        control={control}
        name="dateType"
        rules={{ required: 'Choose the type of date on the label' }}
        render={({ field }) => (
          <ChoiceGroup
            ref={field.ref}
            label="Date type"
            required
            name={field.name}
            value={field.value}
            options={OPTIONS}
            onChange={field.onChange}
            error={errors.dateType?.message}
          />
        )}
      />
      <button type="submit">Save</button>
    </form>
  )
}

describe('ChoiceGroup', () => {
  it('shows the required asterisk but keeps it out of the accessible name', () => {
    render(<Harness />)
    expect(screen.getByRole('group', { name: 'Date type' })).toBeInTheDocument()
    expect(screen.getByText('*')).toHaveAttribute('aria-hidden')
  })

  it('receives focus when it is the only invalid field', async () => {
    render(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Use by' })).toHaveFocus())
    expect(screen.getByText('Choose the type of date on the label')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Use by' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('still lets the user choose with the radios', async () => {
    render(<Harness />)
    await userEvent.click(screen.getByRole('radio', { name: 'Best before' }))
    expect(screen.getByRole('radio', { name: 'Best before' })).toBeChecked()
  })
})
