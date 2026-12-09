import type { SignOutScope, SupabaseClient } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'

/**
 * The only way LOOP signs a user out. Never call `supabase.auth.signOut()` directly: with no
 * options it uses Supabase's `global` scope, which revokes the user's sessions on every device
 * (for the shared demo account, a presenter's laptop included).
 *
 * `local` (auth-js 2.120) does two separate things, in this order:
 *  1. removes this device's session from storage and fires `SIGNED_OUT` (AuthProvider then clears
 *     the query cache and RequireAuth sends the user to /login). This never depends on the network.
 *  2. asks the server to revoke this session's refresh token (`POST /auth/v1/logout?scope=local`).
 *     If that request fails, this device is still signed out but the refresh token stays valid on
 *     the server until it expires. The access token (a JWT) is never revoked by any scope: it
 *     stays valid until it expires.
 *
 * Signing out of every device ("global") is deliberately not part of the normal flow. If LOOP
 * ever needs it (e.g. "Sign out everywhere" after a lost phone), add it as its own explicit,
 * confirmed action rather than changing this default.
 */
export const SIGN_OUT_SCOPE = 'local' satisfies SignOutScope

export type SignOutResult =
  /** Signed out on this device, and the server revoked this session. */
  | { status: 'signed-out' }
  /** Signed out on this device, but the server did not confirm it revoked the session. */
  | { status: 'signed-out-locally'; error: unknown }
  /** Still signed in on this device: nothing changed. */
  | { status: 'failed'; error: unknown }

type Auth = Pick<SupabaseClient['auth'], 'signOut' | 'getSession'>

export async function signOutThisDevice(auth: Auth = supabase.auth): Promise<SignOutResult> {
  let error: unknown
  try {
    error = (await auth.signOut({ scope: SIGN_OUT_SCOPE })).error
  } catch (thrown) {
    // auth-js rethrows an error from a SIGNED_OUT listener after the request has been attempted.
    error = thrown
  }
  if (!error) return { status: 'signed-out' }

  // An error alone does not say whether this device is signed out: look at the stored session.
  let stillSignedIn = true
  try {
    stillSignedIn = (await auth.getSession()).data.session !== null
  } catch {
    // Unknown: report failure rather than claim a sign-out that may not have happened.
  }
  return stillSignedIn ? { status: 'failed', error } : { status: 'signed-out-locally', error }
}
