import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'

const PROBLEM = 'LOOP had a problem. Please try again in a moment.'

/** Ordinary sign-in and sign-up refusals, whose Supabase wording is written for people. */
const REFUSALS = new Set([
  'captcha_failed',
  'email_address_invalid',
  'email_address_not_authorized',
  'email_exists',
  'email_not_confirmed',
  'email_provider_disabled',
  'over_email_send_rate_limit',
  'over_request_rate_limit',
  'signup_disabled',
  'user_already_exists',
  'user_banned',
  'weak_password',
])

/**
 * Plain-language message for a failed sign-in or sign-up, whether returned or thrown. Supabase's
 * own wording is shown only for a recognised refusal; anything else may be technical (a proxy's
 * page, a raw response), so it gets a general message.
 */
export function authErrorMessage(error: unknown): string {
  if (!isAuthError(error)) return PROBLEM
  // One error type covers both "couldn't be reached" (status 0, or a gateway's 502 and up) and
  // "was reached, but failed" (500, 501). Its message is technical either way.
  if (isAuthRetryableFetchError(error))
    return error.status === 500 || error.status === 501
      ? PROBLEM
      : 'We couldn’t reach LOOP. Check your connection and try again.'
  if (error.code === 'invalid_credentials') return 'That email and password don’t match an account.'
  // With no message in the response, auth-js uses the whole response body (JSON) as the message.
  const message = error.message.trim()
  const readable = message !== '' && !/^[{[<]/.test(message)
  return readable && REFUSALS.has(error.code ?? '') ? message : PROBLEM
}
