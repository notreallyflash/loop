import { matchRoutes, type RouteObject } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { RouteHandle } from './layouts/page-title'
import { router } from './router'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

/** Every screen: [path, title]. */
const screens = (routes: readonly RouteObject[]): [string, string | undefined][] =>
  routes.flatMap((r): [string, string | undefined][] =>
    r.children
      ? screens(r.children)
      : [[r.path ?? '', (r.handle as RouteHandle | undefined)?.title]],
  )

describe('router', () => {
  const branch = (path: string) => matchRoutes(router.routes as RouteObject[], path)!

  it('has an error screen inside the app shell, and one around everything', () => {
    const catchers = (path: string) =>
      branch(path).filter((m) => m.route.errorElement !== undefined).length
    expect(catchers('/reminders')).toBe(2)
    expect(catchers('/login')).toBe(1)
  })

  it('still sends unknown addresses to the not-found page', () => {
    for (const path of ['/nowhere', '/items/1/nope'])
      expect(branch(path).at(-1)!.route.handle).toEqual({ title: 'Page not found' })
  })

  it('gives every screen its own title', () => {
    expect(Object.fromEntries(screens(router.routes as RouteObject[]))).toEqual({
      '/login': 'Sign in',
      '/signup': 'Create account',
      '/': 'Today',
      '/inventory': 'Inventory',
      '/items/:id': 'Item details',
      '/items/:id/edit': 'Edit item',
      '/add': 'Add item',
      '/shopping': 'Shopping list',
      '/insights': 'Insights',
      '/reminders': 'Reminders',
      '/account': 'Account',
      '*': 'Page not found',
    })
  })
})
