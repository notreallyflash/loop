import { useCallback, useState } from 'react'
import { signOutThisDevice } from './sign-out'

/**
 * Shown only when this device is still signed in. Not a connection message: with the `local`
 * scope a network failure cannot cause this (the device's session is removed before any request),
 * so the realistic causes are local ones, such as auth-js's storage lock timing out.
 */
export const SIGN_OUT_FAILED = 'We couldn’t sign you out. Please try again.'

/**
 * Sign-out for buttons: current device only (see `sign-out.ts`). On success nothing else is needed:
 * the `SIGNED_OUT` event makes AuthProvider clear cached data and RequireAuth go to /login.
 * `error` is set only when this device is still signed in, so a failure is never shown as success.
 */
export function useSignOut() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const signOut = useCallback(async () => {
    setPending(true)
    setError(null)
    const result = await signOutThisDevice()
    // When signed out, this component is usually already unmounting on the way to /login.
    setPending(false)
    if (result.status === 'failed') setError(SIGN_OUT_FAILED)
    return result
  }, [])

  return { signOut, pending, error }
}
