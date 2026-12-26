import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from './LoginPage'
import { SignupPage } from './SignupPage'

/*
 * The real Supabase client with only the network replaced, so the pages get the errors auth-js
 * really returns. (It never throws a connection failure: it returns its own error type.)
 */
const fetchMock = vi.hoisted(() => vi.fn<typeof fetch>())
vi.mock('@/lib/supabase', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  return {
    supabase: createClient('http://supabase.test', 'test-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: fetchMock },
    }),
  }
})

const UNREACHABLE = 'We couldn’t reach LOOP. Check your connection and try again.'
const PROBLEM = 'LOOP had a problem. Please try again in a moment.'
const WRONG_CREDENTIALS = 'That email and password don’t match an account.'
const PASSWORD = 'a-long-password'

type Reply = () => Promise<Response>
const fails =
  (error: Error): Reply =>
  async () => {
    throw error
  }
const replies =
  (status: number, body: unknown): Reply =>
  async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

const wrongCredentials = replies(400, {
  error_code: 'invalid_credentials',
  msg: 'Invalid login credentials',
})
const accepted = replies(200, {
  access_token: 'token',
  token_type: 'bearer',
  expires_in: 3600,
  refresh_token: 'refresh',
  user: { id: 'u1', email: 'noor@example.com' },
})

/** Every way the service can be out of reach: [what happened, reply, raw text to keep hidden]. */
const OUT_OF_REACH: [string, Reply, string][] = [
  ['no connection (Chrome)', fails(new TypeError('Failed to fetch')), 'Failed to fetch'],
  [
    'no connection (Firefox)',
    fails(new TypeError('NetworkError when attempting to fetch resource.')),
    'NetworkError',
  ],
  ['no connection (Safari)', fails(new TypeError('Load failed')), 'Load failed'],
  ['gateway 502', replies(502, '<html>Bad gateway</html>'), '502'],
  ['gateway 503', replies(503, { message: 'name resolution failed' }), 'name resolution'],
  ['gateway 504', replies(504, ''), '504'],
  ['proxy 522', replies(522, ''), '522'],
]

/** Replies that aren't a recognised refusal: none of their text may be shown. */
const UNEXPECTED: [string, Reply][] = [
  ['server fault (500)', replies(500, { msg: 'Database error querying schema' })],
  ['server fault (501)', replies(501, '<html>Not implemented</html>')],
  ['a proxy’s HTML page', replies(403, '<html>Forbidden</html>')],
  ['no message or code', replies(400, { detail: 'internal', trace: 'x1' })],
  ['a known code but no message', replies(400, { error_code: 'email_not_confirmed', id: 'x1' })],
  ['an empty message', replies(400, { error_code: 'email_not_confirmed', msg: '' })],
  ['a blank message', replies(400, { error_code: 'email_not_confirmed', msg: '  ' })],
  ['a message but no code', replies(400, { msg: 'relation "users" does not exist' })],
  ['an empty code', replies(400, { error_code: '', msg: 'relation "users" does not exist' })],
  ['a code that isn’t text', replies(400, { error_code: 7, msg: 'internal detail' })],
  ['an unknown code', replies(400, { error_code: 'internal_thing', msg: 'internal detail' })],
  ['a missing API key', replies(401, { message: 'No API key found in request' })],
  ['a wrong address', replies(404, { message: 'no Route matched with those values' })],
  // auth-js throws its own TypeError for this one instead of returning an error.
  ['an error the client throws', replies(200, 'null')],
]

const user = userEvent.setup()
const alert = () => screen.findByRole('alert')
const submit = (name: string) => user.click(screen.getByRole('button', { name }))

async function openLogin() {
  render(<LoginPage />, { wrapper: MemoryRouter })
  await user.type(screen.getByLabelText(/^Email/), 'noor@example.com')
  await user.type(screen.getByLabelText(/^Password/), PASSWORD)
}
const signIn = () => submit('Sign in')

async function openSignup() {
  render(<SignupPage />, { wrapper: MemoryRouter })
  await user.type(screen.getByLabelText(/^Your name/), 'Noor')
  await user.type(screen.getByLabelText(/^Email/), 'noor@example.com')
  await user.type(screen.getByLabelText(/^Password/), PASSWORD)
}
const signUp = () => submit('Create account')

beforeEach(() => {
  fetchMock.mockReset()
})

describe('sign-in errors', () => {
  it.each(OUT_OF_REACH)('says LOOP can’t be reached: %s', async (_, reply, raw) => {
    fetchMock.mockImplementation(reply)
    await openLogin()
    await signIn()
    expect((await alert()).textContent).toBe(UNREACHABLE)
    expect(document.body).not.toHaveTextContent(raw)
  })

  it.each(UNEXPECTED)(
    'shows only the safe message, and can be tried again: %s',
    async (_, reply) => {
      fetchMock.mockImplementation(reply)
      await openLogin()
      await signIn()
      expect((await alert()).textContent).toBe(PROBLEM)
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    },
  )

  it('says when the email and password don’t match', async () => {
    fetchMock.mockImplementation(wrongCredentials)
    await openLogin()
    await signIn()
    expect((await alert()).textContent).toBe(WRONG_CREDENTIALS)
  })

  it.each([
    [400, 'email_not_confirmed', 'Email not confirmed'],
    [429, 'over_request_rate_limit', 'Request rate limit reached'],
    [403, 'user_banned', 'User is banned'],
  ])('still shows other sign-in messages (%s %s)', async (status, error_code, msg) => {
    fetchMock.mockImplementation(replies(status, { error_code, msg }))
    await openLogin()
    await signIn()
    expect((await alert()).textContent).toBe(msg)
  })

  it('keeps the form usable: what was typed stays, and trying again can succeed', async () => {
    fetchMock.mockImplementation(fails(new TypeError('Failed to fetch')))
    await openLogin()
    await signIn()
    await alert()
    expect(screen.getByLabelText(/^Email/)).toHaveValue('noor@example.com')
    expect(screen.getByLabelText(/^Password/)).toHaveValue(PASSWORD)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Each attempt shows its own outcome, not the last one's.
    fetchMock.mockImplementation(wrongCredentials)
    await signIn()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(WRONG_CREDENTIALS))

    fetchMock.mockImplementation(accepted)
    await signIn()
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(fetchMock).toHaveBeenCalledTimes(3)
    const sent = JSON.parse(String(fetchMock.mock.lastCall![1]!.body))
    expect(sent).toMatchObject({ email: 'noor@example.com', password: PASSWORD })
  })

  it('while trying again, clears the message and disables the button', async () => {
    fetchMock.mockImplementation(fails(new TypeError('Failed to fetch')))
    await openLogin()
    await signIn()
    await alert()

    let answer!: (response: Response) => void
    fetchMock.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    await signIn()
    expect(await screen.findByRole('button', { name: 'Please wait…' })).toBeDisabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    answer(await wrongCredentials())
    expect((await alert()).textContent).toBe(WRONG_CREDENTIALS)
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })

  it('still checks the fields before sending anything', async () => {
    render(<LoginPage />, { wrapper: MemoryRouter })
    await signIn()
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument()
    expect(screen.getByText('Enter your password')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('sign-up errors', () => {
  it.each(UNEXPECTED)(
    'shows only the safe message, and can be tried again: %s',
    async (_, reply) => {
      fetchMock.mockImplementation(reply)
      await openSignup()
      await signUp()
      expect((await alert()).textContent).toBe(PROBLEM)
      expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled()
    },
  )

  it('says LOOP can’t be reached, and can be tried again', async () => {
    fetchMock.mockImplementation(fails(new TypeError('Failed to fetch')))
    await openSignup()
    await signUp()
    expect((await alert()).textContent).toBe(UNREACHABLE)
    expect(screen.getByLabelText(/^Your name/)).toHaveValue('Noor')
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled()

    fetchMock.mockImplementation(
      replies(422, { error_code: 'user_already_exists', msg: 'User already registered' }),
    )
    await signUp()
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('User already registered'),
    )
  })

  it('still explains a weak password', async () => {
    const msg = 'Password should contain at least one number.'
    fetchMock.mockImplementation(replies(422, { error_code: 'weak_password', msg }))
    await openSignup()
    await signUp()
    expect((await alert()).textContent).toBe(msg)
  })
})
