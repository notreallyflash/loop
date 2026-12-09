/**
 * How shopping-list changes update the cached list. Kept apart from the Supabase calls (passed in
 * as `save`/`remove`) so the ordering and rollback rules are unit-tested against a real
 * QueryClient.
 *
 * The rules:
 * - Changes to one entry are saved one after another, in the order they were made (a mutation
 *   scope per entry), so the saved state is the user's last action. Other entries are not held up.
 * - The list is refetched only once no change is still being saved, so a refetch never replaces
 *   changes shown on screen but not yet saved.
 * - A failed change is undone for its own entry only.
 * - "Clear completed" removes exactly the ticked entries on screen when it was tapped, each in its
 *   own entry's queue and only if it is still ticked by then.
 */
import { MutationObserver, type QueryClient, type UseMutationOptions } from '@tanstack/react-query'
import type { ShoppingEntry } from './api'

export const shoppingKeys = {
  list: ['shopping'] as const,
  add: ['shopping', 'add'] as const,
  entry: (id: string) => ['shopping', 'entry', id] as const,
  /** Removing an entry as part of "Clear completed"; also matches shoppingKeys.entry(id). */
  clearEntry: (id: string) => ['shopping', 'entry', id, 'clear'] as const,
}

const entryScope = (id: string) => ({ id: `shopping-entry:${id}` })

type Entries = ShoppingEntry[]

/** True while any change to the list is still being saved. */
export function isSavingList(queryClient: QueryClient): boolean {
  return queryClient.isMutating({ mutationKey: shoppingKeys.list }) > 0
}

/** Clients with an idle check already waiting, so changes finishing together share it. */
const idleCheckScheduled = new WeakSet<QueryClient>()

/**
 * Refetches the list once no change is being saved; the last one to finish refetches, once.
 * Called from onSettled. The check waits a task, until this change has finished: checked
 * straight away, changes finishing at the same moment each see the other still saving, and none
 * refetches. Not awaited, so a change that starts meanwhile can cancel the refetch and refetch
 * later itself.
 */
export function refetchWhenIdle(queryClient: QueryClient): void {
  if (idleCheckScheduled.has(queryClient)) return
  idleCheckScheduled.add(queryClient)
  setTimeout(() => {
    idleCheckScheduled.delete(queryClient)
    if (!isSavingList(queryClient))
      void queryClient.invalidateQueries({ queryKey: shoppingKeys.list })
  }, 0)
}

/**
 * For the list query: never refetch over changes still being saved, whether the page mounts,
 * the window regains focus or the connection comes back. The last change to finish refetches.
 */
export function listRefetchGuards(queryClient: QueryClient) {
  const unlessSaving = () => !isSavingList(queryClient)
  return {
    refetchOnMount: unlessSaving,
    refetchOnWindowFocus: unlessSaving,
    refetchOnReconnect: unlessSaving,
  }
}

function setChecked(queryClient: QueryClient, id: string, checked: boolean) {
  queryClient.setQueryData<Entries>(shoppingKeys.list, (entries) =>
    entries?.map((e) => (e.id === id ? { ...e, is_checked: checked } : e)),
  )
}

/** Ticks one entry on or off: shown at once, in place. */
export function checkedMutation(
  queryClient: QueryClient,
  id: string,
  save: (checked: boolean) => Promise<void>,
): UseMutationOptions<void, unknown, boolean, { before: boolean | undefined }> {
  return {
    mutationKey: shoppingKeys.entry(id),
    scope: entryScope(id),
    mutationFn: (checked) => save(checked),
    onMutate: async (checked) => {
      await queryClient.cancelQueries({ queryKey: shoppingKeys.list })
      const before = queryClient
        .getQueryData<Entries>(shoppingKeys.list)
        ?.find((e) => e.id === id)?.is_checked
      setChecked(queryClient, id, checked)
      return { before }
    },
    onError: (_error, _checked, context) => {
      // A later change to this entry is still waiting to be saved: it holds the latest choice.
      if (queryClient.isMutating({ mutationKey: shoppingKeys.entry(id) }) > 1) return
      if (context?.before !== undefined) setChecked(queryClient, id, context.before)
    },
    onSettled: () => refetchWhenIdle(queryClient),
  }
}

/** The list's own order (oldest first, then by name), as the list query returns it. */
const listOrder = (a: ShoppingEntry, b: ShoppingEntry) =>
  a.created_at < b.created_at
    ? -1
    : a.created_at > b.created_at
      ? 1
      : a.name < b.name
        ? -1
        : a.name > b.name
          ? 1
          : 0

/** Puts an entry back where the list query would place it, unless it is already there. */
function restoreEntry(list: Entries | undefined, entry: ShoppingEntry): Entries | undefined {
  if (!list || list.some((e) => e.id === entry.id)) return list
  const index = list.findIndex((e) => listOrder(e, entry) > 0)
  return index === -1 ? [...list, entry] : [...list.slice(0, index), entry, ...list.slice(index)]
}

/**
 * Removes one entry: gone from the list at once, put back in its place if the delete fails.
 * Shares the entry's scope, so it waits for that entry's pending ticks.
 */
export function removeMutation(
  queryClient: QueryClient,
  id: string,
  remove: () => Promise<void>,
  kind: 'remove' | 'clear' = 'remove',
): UseMutationOptions<void, unknown, void, { entry?: ShoppingEntry }> {
  return {
    mutationKey: kind === 'clear' ? shoppingKeys.clearEntry(id) : shoppingKeys.entry(id),
    scope: entryScope(id),
    mutationFn: () => remove(),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: shoppingKeys.list })
      const entry = queryClient.getQueryData<Entries>(shoppingKeys.list)?.find((e) => e.id === id)
      queryClient.setQueryData<Entries>(shoppingKeys.list, (list) =>
        list?.filter((e) => e.id !== id),
      )
      return { entry }
    },
    onError: (_error, _vars, context) => {
      const entry = context?.entry
      if (entry)
        queryClient.setQueryData<Entries>(shoppingKeys.list, (list) => restoreEntry(list, entry))
    },
    onSettled: () => refetchWhenIdle(queryClient),
  }
}

export type ClearResult = {
  /** Entries whose removal was saved; one no longer ticked by then stays on the server. */
  removed: string[]
  failed: { id: string; error: unknown }[]
}

/**
 * "Clear completed": removes exactly the entries given (the ticked ones on screen when it was
 * tapped), never others ticked since. Each is removed like a single entry (gone at once, put back
 * in place if its delete fails) and waits for that entry's pending ticks. `removeIfTicked` must
 * delete the entry only if it is still ticked when it runs, so one unticked in the meantime stays.
 * Entries already being cleared are skipped, so tapping again before the list updates does
 * nothing more. Never throws: failures are returned.
 */
export async function clearCompleted(
  queryClient: QueryClient,
  ids: readonly string[],
  removeIfTicked: (id: string) => Promise<void>,
): Promise<ClearResult> {
  const toClear = [...new Set(ids)].filter(
    (id) => queryClient.isMutating({ mutationKey: shoppingKeys.clearEntry(id) }) === 0,
  )
  const results = await Promise.allSettled(
    toClear.map((id) =>
      new MutationObserver(
        queryClient,
        removeMutation(queryClient, id, () => removeIfTicked(id), 'clear'),
      ).mutate(),
    ),
  )
  const result: ClearResult = { removed: [], failed: [] }
  results.forEach((r, i) => {
    const id = toClear[i]!
    if (r.status === 'fulfilled') result.removed.push(id)
    else result.failed.push({ id, error: r.reason })
  })
  return result
}
