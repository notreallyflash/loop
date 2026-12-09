import { Icon } from '@/components/icons/Icon'
import { ButtonLink } from '@/components/ui/Button'

/** Any unknown address inside the app. Offers the two main places to go next. */
export function NotFoundPage() {
  return (
    <section
      aria-labelledby="not-found-title"
      className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-(--radius-hero) bg-sage px-6 py-12 text-center lg:mt-8 lg:py-16"
    >
      <span className="grid size-14 place-items-center rounded-full bg-forest text-lime">
        <Icon name="leaf" size={28} />
      </span>
      <p className="text-xs font-semibold tracking-wide text-forest uppercase">Error 404</p>
      <h1 id="not-found-title" className="font-display text-h1 font-bold text-charcoal">
        We couldn’t find that page
      </h1>
      <p className="max-w-sm text-sm text-charcoal">
        The link may be out of date, or the address may have a typo.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-3">
        <ButtonLink to="/">Go to Today</ButtonLink>
        <ButtonLink to="/inventory" variant="secondary">
          Open inventory
        </ButtonLink>
      </div>
    </section>
  )
}
