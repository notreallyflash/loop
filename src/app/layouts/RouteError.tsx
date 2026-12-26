import { useLocation, useNavigate } from 'react-router'
import { Icon } from '@/components/icons/Icon'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Wordmark } from '@/components/ui/Wordmark'

/**
 * Shown when a screen fails unexpectedly (a route's `errorElement`, see ../router). Says nothing
 * about the cause: React Router already logs it to the console. Unknown addresses are not errors;
 * they get NotFoundPage.
 */
export function RouteError({ fullPage = false }: { fullPage?: boolean }) {
  const navigate = useNavigate()
  const { pathname, search, state } = useLocation()

  const card = (
    <section
      role="alert"
      aria-labelledby="route-error-title"
      className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-(--radius-hero) bg-sage px-6 py-12 text-center lg:mt-8 lg:py-16"
    >
      <span className="grid size-14 place-items-center rounded-full bg-forest text-lime">
        <Icon name="leaf" size={28} />
      </span>
      <h1 id="route-error-title" className="font-display text-h1 font-bold text-charcoal">
        Something went wrong
      </h1>
      <p className="max-w-sm text-sm text-charcoal">
        We couldn’t show this page. Try again, or start over from Today.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-3">
        {/* Visiting the same address again makes React Router render the screen afresh. */}
        <Button onClick={() => navigate(pathname + search, { replace: true, state })}>
          Try again
        </Button>
        {/* A full page load, so whatever caused the failure is cleared from memory. */}
        <ButtonLink to="/" reloadDocument variant="secondary">
          Go to Today
        </ButtonLink>
      </div>
    </section>
  )

  if (!fullPage) return card
  return (
    <main className="flex min-h-dvh flex-col justify-center gap-8 px-5 py-12">
      <div className="text-center">
        <Wordmark />
      </div>
      {card}
    </main>
  )
}
