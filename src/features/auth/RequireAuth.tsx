import { Navigate, Outlet, useLocation } from 'react-router'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from './auth-context'

type FromState = { from?: string } | null

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <Spinner fullPage />
  if (!session) {
    const from = location.pathname + location.search
    return <Navigate to="/login" replace state={{ from }} />
  }
  return <Outlet />
}

/**
 * Signed-in users don't need the auth pages. This also completes sign-in: the
 * session arrives here first, so it must honour the deep link the user asked for.
 */
export function RedirectIfAuthed() {
  const { session, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner fullPage />
  if (session) {
    const from = (location.state as FromState)?.from
    return <Navigate to={from?.startsWith('/') && !from.startsWith('//') ? from : '/'} replace />
  }
  return <Outlet />
}
