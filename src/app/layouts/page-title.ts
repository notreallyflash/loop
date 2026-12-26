/** What a route can declare in its `handle` (see ../router). */
export type RouteHandle = { title?: string }

/** "Reminders · LOOP", from the deepest matched route that has a title. */
export function pageTitle(handles: readonly (RouteHandle | undefined)[]): string {
  const title = handles.findLast((handle) => handle?.title)?.title
  return title ? `${title} · LOOP` : 'LOOP'
}
