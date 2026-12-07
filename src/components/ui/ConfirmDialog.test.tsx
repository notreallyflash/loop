import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'

const noop = () => {}

describe('ConfirmDialog', () => {
  it('is named by its own title, even with several dialogs on the page', () => {
    render(
      <>
        <ConfirmDialog
          open={false}
          title="Mark as used?"
          confirmLabel="Mark as used"
          onConfirm={noop}
          onCancel={noop}
        >
          <p>First</p>
        </ConfirmDialog>
        <ConfirmDialog
          open={false}
          title="Mark as discarded?"
          confirmLabel="Mark as discarded"
          onConfirm={noop}
          onCancel={noop}
        >
          <p>Second</p>
        </ConfirmDialog>
      </>,
    )
    // jsdom leaves closed dialogs nameless (it skips their hidden content), so
    // check the wiring itself: each dialog points at its own title.
    const [used, discarded] = screen.getAllByRole('dialog', { hidden: true })
    const titleOf = (dialog: HTMLElement) =>
      document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent

    expect(titleOf(used!)).toBe('Mark as used?')
    expect(titleOf(discarded!)).toBe('Mark as discarded?')
    expect(used!.getAttribute('aria-labelledby')).not.toBe(
      discarded!.getAttribute('aria-labelledby'),
    )
  })
})
