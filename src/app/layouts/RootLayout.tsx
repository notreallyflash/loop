import { useEffect } from 'react'
import { Outlet, ScrollRestoration, useMatches, type Location } from 'react-router'
import { pageTitle, type RouteHandle } from './page-title'

/** Lists that people open an item from and come back to. */
const KEEPS_PLACE = new Set(['/reminders', '/inventory'])

/**
 * These lists remember their scroll position by path, because the in-app "back" link is a new
 * history entry, and so Inventory doesn't jump to the top as its search and filters change the
 * URL. Every other screen opens at the top, and browser Back/Forward returns to where it was.
 */
const scrollKey = ({ pathname, key }: Location) => (KEEPS_PLACE.has(pathname) ? pathname : key)

/** Wraps every route: names the browser tab and manages scroll position. Adds no markup. */
export function RootLayout() {
  const title = pageTitle(useMatches().map((match) => match.handle as RouteHandle | undefined))

  useEffect(() => {
    document.title = title
  }, [title])

  return (
    <>
      <Outlet />
      <ScrollRestoration getKey={scrollKey} />
    </>
  )
}
