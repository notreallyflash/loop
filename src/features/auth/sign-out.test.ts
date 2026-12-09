import { AuthApiError, AuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { SIGN_OUT_SCOPE, signOutThisDevice } from './sign-out'

// The real client is never used here: every test passes its own fake `auth`.
vi.mock('@/lib/supabase', () => ({ supabase: { auth: {} } }))

const SESSION = { access_token: 'a', user: { id: 'u1' } } as unknown as Session

function fakeAuth({
  signOutError = null as Error | null,
  signOutThrows = null as Error | null,
  sessionAfter = null as Session | null,
  getSessionThrows = false,
} = {}) {
  return {
    signOut: vi.fn(async () => {
      if (signOutThrows) throw signOutThrows
      return { error: signOutError }
    }),
    getSession: vi.fn(async () => {
      if (getSessionThrows) throw new Error('storage unavailable')
      return { data: { session: sessionAfter }, error: null }
    }),
  } as unknown as Parameters<typeof signOutThisDevice>[0] & {
    signOut: ReturnType<typeof vi.fn>
    getSession: ReturnType<typeof vi.fn>
  }
}

describe('signOutThisDevice', () => {
  it('signs out of this device only: the local scope, never the global default', async () => {
    const auth = fakeAuth()
    await signOutThisDevice(auth)
    expect(SIGN_OUT_SCOPE).toBe('local')
    expect(auth.signOut).toHaveBeenCalledTimes(1)
    expect(auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('reports success when the server confirms, without a second look', async () => {
    const auth = fakeAuth()
    expect(await signOutThisDevice(auth)).toEqual({ status: 'signed-out' })
    expect(auth.getSession).not.toHaveBeenCalled()
  })

  it('reports a local-only sign-out when the device is signed out but the server did not confirm', async () => {
    const error = new AuthRetryableFetchError('Failed to fetch', 0)
    const result = await signOutThisDevice(fakeAuth({ signOutError: error, sessionAfter: null }))
    expect(result).toEqual({ status: 'signed-out-locally', error })
  })

  it('reports failure, not success, when this device is still signed in', async () => {
    const error = new AuthApiError('Server error', 500, 'unexpected_failure')
    const result = await signOutThisDevice(fakeAuth({ signOutError: error, sessionAfter: SESSION }))
    expect(result).toEqual({ status: 'failed', error })
  })

  it('handles a thrown error (e.g. from a SIGNED_OUT listener) by checking the session', async () => {
    const thrown = new Error('listener failed')
    expect(await signOutThisDevice(fakeAuth({ signOutThrows: thrown }))).toEqual({
      status: 'signed-out-locally',
      error: thrown,
    })
    expect(
      await signOutThisDevice(fakeAuth({ signOutThrows: thrown, sessionAfter: SESSION })),
    ).toEqual({ status: 'failed', error: thrown })
  })

  it('reports failure when it cannot tell whether the device is signed out', async () => {
    const error = new Error('boom')
    const result = await signOutThisDevice(
      fakeAuth({ signOutError: error, getSessionThrows: true }),
    )
    expect(result).toEqual({ status: 'failed', error })
  })
})
