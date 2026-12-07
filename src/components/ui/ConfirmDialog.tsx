import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from './Button'

type ConfirmDialogProps = {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
  error?: string
}

/**
 * Modal confirmation on the native <dialog>: focus is trapped, Escape cancels
 * and the page behind is inert. Cancel is focused first, so a stray Enter
 * never confirms a status change.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  error,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onCancel()
      }}
      className="m-auto w-[min(100%-2.5rem,26rem)] rounded-(--radius-panel) bg-ivory p-6 text-charcoal backdrop:bg-charcoal/50"
    >
      <h2 id={titleId} className="font-display text-h2 font-bold">
        {title}
      </h2>
      <div className="mt-2 text-sm">{children}</div>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-(--radius-field) bg-danger px-3 py-2 text-sm text-danger-ink"
        >
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={busy} autoFocus>
          Cancel
        </Button>
        <Button onClick={onConfirm} loading={busy}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  )
}
