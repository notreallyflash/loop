import clsx from 'clsx'
import { Link, NavLink, Outlet } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { Wordmark } from '@/components/ui/Wordmark'
import { useAuth } from '@/features/auth/auth-context'
import { supabase } from '@/lib/supabase'
import { NAV_ITEMS } from './nav'

/**
 * Mobile (< 1024px): Figma layout — top bar with wordmark + bell, fixed
 * bottom tab bar. Desktop (>= 1024px): the same nav as a sidebar with a wider
 * content column. Logical properties (ps/pe/start/end) keep it RTL-ready.
 */
export function AppShell() {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      <Sidebar />
      <div className="flex min-h-dvh flex-col">
        <MobileTopBar />
        <main className="mx-auto w-full max-w-5xl flex-1 px-5 pt-4 pb-28 lg:px-10 lg:pt-10 lg:pb-12">
          <Outlet />
        </main>
      </div>
      <BottomNav />
    </div>
  )
}

function MobileTopBar() {
  return (
    <header className="flex items-center justify-between px-5 pt-6 lg:hidden">
      <Link to="/" aria-label="LOOP home">
        <Wordmark />
      </Link>
      <div className="flex items-center gap-1">
        <Link
          to="/account"
          aria-label="Account"
          className="grid size-10 place-items-center rounded-full text-charcoal hover:bg-sage"
        >
          <span className="grid size-7 place-items-center rounded-full bg-sage text-xs font-bold text-forest">
            <AccountInitial />
          </span>
        </Link>
        <Link
          to="/reminders"
          aria-label="Reminders"
          className="grid size-10 place-items-center rounded-full text-charcoal hover:bg-sage"
        >
          <Icon name="bell" />
        </Link>
      </div>
    </header>
  )
}

function BottomNav() {
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-ivory pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {NAV_ITEMS.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                clsx(
                  'flex flex-col items-center gap-1.5 pt-3 pb-3 text-2xs font-semibold',
                  isActive ? 'text-forest' : 'text-muted hover:text-forest',
                )
              }
            >
              <Icon name={item.icon} size={22} />
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

function Sidebar() {
  const { session } = useAuth()
  return (
    <aside className="sticky top-0 hidden h-dvh flex-col border-e border-line bg-ivory px-5 py-8 lg:flex">
      <Link to="/" aria-label="LOOP home" className="px-3">
        <Wordmark />
      </Link>
      <p className="mt-2 px-3 text-xs font-medium text-muted">Own smarter. Waste less.</p>

      <nav aria-label="Primary" className="mt-10">
        <ul className="flex flex-col gap-1">
          {[...NAV_ITEMS, { to: '/reminders', label: 'Reminders', icon: 'bell' as const }].map(
            (item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={'end' in item ? item.end : undefined}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-3 rounded-(--radius-card) px-3 py-2.5 text-sm font-semibold transition-colors',
                      isActive ? 'bg-forest text-ivory' : 'text-charcoal hover:bg-sage',
                    )
                  }
                >
                  <Icon name={item.icon} size={20} />
                  {item.label}
                </NavLink>
              </li>
            ),
          )}
        </ul>
      </nav>

      <div className="mt-auto flex flex-col gap-2 rounded-(--radius-panel) bg-sage p-4">
        <p className="truncate text-xs font-semibold text-forest" title={session?.user.email}>
          {session?.user.email}
        </p>
        <button
          type="button"
          onClick={() => supabase.auth.signOut()}
          className="self-start text-xs font-bold text-forest underline-offset-2 hover:underline"
        >
          Sign out
        </button>
      </div>
    </aside>
  )
}

function AccountInitial() {
  const { session } = useAuth()
  const name =
    (session?.user.user_metadata?.display_name as string | undefined) ?? session?.user.email ?? '?'
  return <>{name.charAt(0).toUpperCase()}</>
}
