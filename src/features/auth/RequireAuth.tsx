import { Navigate, Outlet, useLocation } from 'react-router'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from './auth-context'

export function RequireAuth() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <Spinner fullPage />
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}

export function RedirectIfAuthed() {
  const { session, loading } = useAuth()
  if (loading) return <Spinner fullPage />
  if (session) return <Navigate to="/" replace />
  return <Outlet />
}
