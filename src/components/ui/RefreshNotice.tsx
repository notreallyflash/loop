import type { ReactNode } from 'react'
import { Button } from './Button'
import { Notice } from './Notice'

type RefreshNoticeProps = { children: ReactNode; onRetry: () => void; retrying: boolean }

/** A background refresh failed, but what was already loaded is still on screen below this. */
export function RefreshNotice({ children, onRetry, retrying }: RefreshNoticeProps) {
  return (
    <Notice
      tone="error"
      actions={
        <Button variant="secondary" onClick={onRetry} loading={retrying}>
          Try again
        </Button>
      }
    >
      {children}
    </Notice>
  )
}
