import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { AuthContext, type AuthState } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [state, setState] = useState<AuthState>({ session: null, loading: true })
  const userId = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    const apply = (session: AuthState['session']) => {
      const nextId = session?.user.id ?? null
      // Never show one user's cached data to another. Only clear when the user
      // actually changes: Supabase re-emits SIGNED_IN (e.g. on session checks),
      // and clearing mid-request would orphan in-flight queries.
      if (userId.current !== undefined && userId.current !== nextId) queryClient.clear()
      userId.current = nextId
      setState({ session, loading: false })
    }

    supabase.auth.getSession().then(({ data }) => apply(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, session) => apply(session))
    return () => data.subscription.unsubscribe()
  }, [queryClient])

  return <AuthContext value={state}>{children}</AuthContext>
}
