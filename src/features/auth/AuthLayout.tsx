import { Outlet } from 'react-router'
import { Wordmark } from '@/components/ui/Wordmark'

/** Sign-in / sign-up frame. Desktop adds a forest brand panel (hero card style). */
export function AuthLayout() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-forest p-12 text-ivory lg:flex">
        <span className="font-display text-h1 font-bold text-lime">LOOP</span>
        <div className="flex flex-col gap-4">
          <p className="text-xs font-medium tracking-wide text-lime uppercase">
            Household inventory
          </p>
          <p className="max-w-md font-display text-display font-bold">Own smarter. Waste less.</p>
          <p className="max-w-md text-body text-sage">
            Keep track of what you have, see what needs using first, and plan your shopping around
            it.
          </p>
        </div>
        <span />
      </section>
      <section className="flex flex-col justify-center px-5 py-12 sm:px-10">
        <div className="mx-auto flex w-full max-w-sm flex-col gap-8">
          <div className="lg:hidden">
            <Wordmark />
          </div>
          <Outlet />
        </div>
      </section>
    </div>
  )
}
