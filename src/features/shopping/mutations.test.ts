import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShoppingEntry } from './api'
import {
  checkedMutation,
  clearCompleted,
  isSavingList,
  listRefetchGuards,
  removeMutation,
  shoppingKeys,
} from './mutations'

const entry = (id: string, is_checked = false) =>
  ({
    id,
    name: id,
    is_checked,
    quantity: null,
    unit: null,
    created_at: '',
    category: null,
  }) as ShoppingEntry

/** A promise the test settles by hand. */
function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/**
 * A list query backed by a fake server, with a mounted observer as on the page. Saves are held
 * until the test resolves or rejects them, and only then change the server.
 */
function setup(initial: ShoppingEntry[]) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let server = initial.map((e) => ({ ...e }))
  let fetches = 0
  let holdFetches = false
  const observer = new QueryObserver(queryClient, {
    queryKey: shoppingKeys.list,
    staleTime: Infinity,
    queryFn: () => {
      fetches++
      if (holdFetches) return new Promise<ShoppingEntry[]>(() => {})
      return Promise.resolve(server.map((e) => ({ ...e })))
    },
  })
  const unsubscribe = observer.subscribe(() => {})

  const saves: { id: string; checked: boolean; done: ReturnType<typeof deferred> }[] = []
  /** A save the test settles by hand; the server changes only once it succeeds. */
  const saveFor = async (id: string, value: boolean) => {
    const done = deferred()
    saves.push({ id, checked: value, done })
    await done.promise
    server = server.map((e) => (e.id === id ? { ...e, is_checked: value } : e))
  }
  const tick = (id: string, checked: boolean) => {
    const options = checkedMutation(queryClient, id, (value) => saveFor(id, value))
    return new MutationObserver(queryClient, options).mutate(checked).catch(() => {})
  }

  const removes: { id: string; done: ReturnType<typeof deferred> }[] = []
  const remove = (id: string) => {
    const options = removeMutation(queryClient, id, async () => {
      const done = deferred()
      removes.push({ id, done })
      await done.promise
      server = server.filter((e) => e.id !== id)
    })
    return new MutationObserver(queryClient, options).mutate().catch(() => {})
  }

  /** Clear completed, with a delete that (like the real one) only removes a still-ticked row. */
  const deletes: { id: string; done: ReturnType<typeof deferred> }[] = []
  const clear = (ids: string[]) =>
    clearCompleted(queryClient, ids, async (id) => {
      const done = deferred()
      deletes.push({ id, done })
      await done.promise
      server = server.filter((e) => !(e.id === id && e.is_checked))
    })
  /** What "Clear completed" captures: the ticked entries on screen right now. */
  const tickedOnScreen = () =>
    queryClient
      .getQueryData<ShoppingEntry[]>(shoppingKeys.list)!
      .filter((e) => e.is_checked)
      .map((e) => e.id)

  const shown = () =>
    queryClient
      .getQueryData<ShoppingEntry[]>(shoppingKeys.list)!
      .map((e) => `${e.id}:${e.is_checked ? 'x' : '-'}`)

  return {
    queryClient,
    tick,
    remove,
    saves,
    removes,
    shown,
    saveFor,
    clear,
    deletes,
    tickedOnScreen,
    server: () => server.map((e) => `${e.id}:${e.is_checked ? 'x' : '-'}`),
    serverEntries: () => server.map((e) => ({ ...e })),
    fetches: () => fetches,
    holdFetches: () => (holdFetches = true),
    loaded: () => vi.waitFor(() => expect(fetches).toBe(1)),
    unsubscribe,
  }
}

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

async function start(initial: ShoppingEntry[]) {
  const t = setup(initial)
  cleanup = t.unsubscribe
  await t.loaded()
  await vi.waitFor(() => expect(t.shown()).toHaveLength(initial.length))
  return t
}

describe('ticking entries (M4)', () => {
  it('saves changes to one entry one after another, in the order they were made', async () => {
    const t = await start([entry('a')])
    const all = [t.tick('a', true), t.tick('a', false), t.tick('a', true)]

    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    expect(t.shown()).toEqual(['a:x']) // the last tap shows at once
    await new Promise((r) => setTimeout(r, 20))
    expect(t.saves).toHaveLength(1) // the next save waits for the first

    t.saves[0]!.done.resolve()
    await vi.waitFor(() => expect(t.saves).toHaveLength(2))
    t.saves[1]!.done.resolve()
    await vi.waitFor(() => expect(t.saves).toHaveLength(3))
    t.saves[2]!.done.resolve()
    await Promise.all(all)

    expect(t.saves.map((s) => s.checked)).toEqual([true, false, true])
    expect(t.server()).toEqual(['a:x']) // the user's last action is what is saved
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['a:x'])
  })

  it('does not hold up other entries', async () => {
    const t = await start([entry('a'), entry('b')])
    void t.tick('a', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    void t.tick('b', true)
    await vi.waitFor(() => expect(t.saves.map((s) => s.id)).toEqual(['a', 'b']))
    t.saves.forEach((s) => s.done.resolve())
  })

  it('does not refetch over changes still being saved', async () => {
    const t = await start([entry('a'), entry('b')])
    const a = t.tick('a', true)
    const b = t.tick('b', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(2))

    t.saves[1]!.done.resolve() // b is saved while a is still saving
    await b
    await new Promise((r) => setTimeout(r, 20)) // past the deferred idle check
    expect(t.fetches()).toBe(1) // no refetch yet: it would show a as unticked
    expect(t.shown()).toEqual(['a:x', 'b:x'])
    expect(isSavingList(t.queryClient)).toBe(true)

    t.saves[0]!.done.resolve()
    await a
    await vi.waitFor(() => expect(t.fetches()).toBe(2)) // the last change to finish refetches
    expect(isSavingList(t.queryClient)).toBe(false)
    expect(t.shown()).toEqual(['a:x', 'b:x'])
  })

  it('undoes a failed change for that entry only', async () => {
    const t = await start([entry('a'), entry('b')])
    const a = t.tick('a', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    const b = t.tick('b', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(2))
    t.saves[1]!.done.resolve()
    await b

    t.holdFetches() // show only what the rollback did, not a refetch
    t.saves[0]!.done.reject(new Error('boom'))
    await a
    expect(t.shown()).toEqual(['a:-', 'b:x'])
    expect(t.server()).toEqual(['a:-', 'b:x'])
  })

  it('keeps the latest choice when an earlier change fails while a later one is waiting', async () => {
    const t = await start([entry('a')])
    const first = t.tick('a', true)
    const second = t.tick('a', false)
    const third = t.tick('a', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))

    t.holdFetches()
    t.saves[0]!.done.reject(new Error('boom'))
    await first
    expect(t.shown()).toEqual(['a:x']) // not flipped back: later taps are still to be saved

    await vi.waitFor(() => expect(t.saves).toHaveLength(2))
    t.saves[1]!.done.resolve()
    await second
    await vi.waitFor(() => expect(t.saves).toHaveLength(3))
    t.saves[2]!.done.resolve()
    await third
    expect(t.server()).toEqual(['a:x'])
    expect(t.shown()).toEqual(['a:x'])
  })
})

describe('removing entries', () => {
  it('removes at once and puts a failed removal back in its place', async () => {
    const t = await start([entry('a'), entry('b'), entry('c')])
    const removing = t.remove('b')
    await vi.waitFor(() => expect(t.removes).toHaveLength(1))
    expect(t.shown()).toEqual(['a:-', 'c:-'])

    t.holdFetches()
    t.removes[0]!.done.reject(new Error('boom'))
    await removing
    expect(t.shown()).toEqual(['a:-', 'b:-', 'c:-'])
  })

  it('waits for the entry’s pending ticks before deleting it', async () => {
    const t = await start([entry('a')])
    void t.tick('a', true)
    const removing = t.remove('a')
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(t.removes).toHaveLength(0)

    t.saves[0]!.done.resolve()
    await vi.waitFor(() => expect(t.removes).toHaveLength(1))
    t.removes[0]!.done.resolve()
    await removing
    expect(t.server()).toEqual([])
  })
})

describe('mutation lifecycle edge cases', () => {
  it('refetches when two changes finish at the same moment', async () => {
    const t = await start([entry('a'), entry('b')])
    const a = t.tick('a', true)
    const b = t.tick('b', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(2))
    t.saves[0]!.done.resolve()
    t.saves[1]!.done.resolve()
    await Promise.all([a, b])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['a:x', 'b:x'])
  })

  it('accepts a new change to an entry after its last change failed', async () => {
    const t = await start([entry('a')])
    const first = t.tick('a', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    t.saves[0]!.done.reject(new Error('boom'))
    await first
    expect(t.shown()).toEqual(['a:-'])

    const again = t.tick('a', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(2)) // the entry's queue is not stuck
    t.saves[1]!.done.resolve()
    await again
    expect(t.server()).toEqual(['a:x'])
    await vi.waitFor(() => expect(t.shown()).toEqual(['a:x']))
  })

  it('keeps an entry removed when a tick queued before the removal fails', async () => {
    const t = await start([entry('a'), entry('b')])
    const ticking = t.tick('a', true)
    const removing = t.remove('a')
    await vi.waitFor(() => expect(t.shown()).toEqual(['b:-']))
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    t.saves[0]!.done.reject(new Error('boom'))
    await ticking
    expect(t.shown()).toEqual(['b:-']) // not brought back by the tick's rollback

    await vi.waitFor(() => expect(t.removes).toHaveLength(1))
    t.removes[0]!.done.resolve()
    await removing
    expect(t.server()).toEqual(['b:-'])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['b:-'])
  })

  it('puts back a failed removal with the tick that was saved before it', async () => {
    const t = await start([entry('a')])
    const ticking = t.tick('a', true)
    const removing = t.remove('a')
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    t.saves[0]!.done.resolve()
    await ticking
    await vi.waitFor(() => expect(t.removes).toHaveLength(1))
    t.removes[0]!.done.reject(new Error('boom'))
    await removing
    expect(t.shown()).toEqual(['a:x'])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['a:x'])
  })

  it('finishes a change after the row that started it is gone (unmounted)', async () => {
    const t = await start([entry('a')])
    const options = checkedMutation(t.queryClient, 'a', () => t.saveFor('a', true))
    const observer = new MutationObserver(t.queryClient, options)
    const unsubscribe = observer.subscribe(() => {})
    const pending = observer.mutate(true)
    unsubscribe() // the row unmounts while its save is still running
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    t.saves[0]!.done.resolve()
    await pending
    expect(t.server()).toEqual(['a:x'])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['a:x'])
  })

  it('a page mounting while a change is saving does not show the old state', async () => {
    const t = await start([entry('a')])
    const ticking = t.tick('a', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))

    // The page mounts again (e.g. back from item details) and its data is stale.
    const page = new QueryObserver(t.queryClient, {
      queryKey: shoppingKeys.list,
      queryFn: () => Promise.resolve(t.serverEntries()),
      staleTime: 0,
      ...listRefetchGuards(t.queryClient),
    })
    const unsubscribe = page.subscribe(() => {})
    await new Promise((r) => setTimeout(r, 20))
    expect(t.shown()).toEqual(['a:x'])

    t.saves[0]!.done.resolve()
    await ticking
    await vi.waitFor(() => expect(t.shown()).toEqual(['a:x']))
    unsubscribe()
  })
})

describe('clear completed (L3)', () => {
  const settle = () => new Promise((r) => setTimeout(r, 20))

  it('keeps an entry unticked just before Clear completed is tapped', async () => {
    const t = await start([entry('a', true), entry('b', true)])
    const untick = t.tick('a', false)
    await vi.waitFor(() => expect(t.shown()).toEqual(['a:-', 'b:x']))

    const clearing = t.clear(t.tickedOnScreen()) // captures b only
    await vi.waitFor(() => expect(t.deletes.map((d) => d.id)).toEqual(['b']))
    expect(t.shown()).toEqual(['a:-'])
    t.saves[0]!.done.resolve()
    t.deletes[0]!.done.resolve()
    await Promise.all([untick, clearing])

    expect(t.server()).toEqual(['a:-'])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['a:-'])
  })

  it('keeps an entry that is unticked before its delete runs, even if it was captured', async () => {
    const t = await start([entry('a', true)])
    const untick = t.tick('a', false)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    const clearing = t.clear(['a']) // captured as ticked, e.g. from a render a moment earlier
    await settle()
    expect(t.deletes).toHaveLength(0) // waits for the untick

    t.saves[0]!.done.resolve()
    await vi.waitFor(() => expect(t.deletes).toHaveLength(1))
    t.deletes[0]!.done.resolve() // deletes only a still-ticked row: nothing
    const result = await clearing
    await untick

    expect(result.failed).toEqual([])
    expect(t.server()).toEqual(['a:-'])
    await vi.waitFor(() => expect(t.shown()).toEqual(['a:-'])) // back from the refetch
  })

  it('does not remove an entry ticked while Clear completed is pending', async () => {
    const t = await start([entry('a', true), entry('b')])
    const clearing = t.clear(t.tickedOnScreen())
    await vi.waitFor(() => expect(t.deletes).toHaveLength(1))
    const tickB = t.tick('b', true)
    await vi.waitFor(() => expect(t.saves).toHaveLength(1))
    t.saves[0]!.done.resolve()
    await tickB
    t.deletes[0]!.done.resolve()
    await clearing

    expect(t.deletes.map((d) => d.id)).toEqual(['a'])
    expect(t.server()).toEqual(['b:x'])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual(['b:x'])
  })

  it('removes only the entries given, not others ticked on the server', async () => {
    const t = await start([entry('a', true), entry('b', true)])
    const clearing = t.clear(['a'])
    await vi.waitFor(() => expect(t.deletes).toHaveLength(1))
    t.deletes[0]!.done.resolve()
    await clearing
    expect(t.server()).toEqual(['b:x'])
  })

  it('puts back only the entries whose delete failed, in their places', async () => {
    const t = await start([entry('a', true), entry('b', true), entry('c', true), entry('d')])
    const clearing = t.clear(t.tickedOnScreen())
    await vi.waitFor(() => expect(t.deletes).toHaveLength(3))
    expect(t.shown()).toEqual(['d:-'])

    t.holdFetches() // show only what the rollbacks did
    const byId = (id: string) => t.deletes.find((d) => d.id === id)!.done
    byId('c').reject(new Error('boom')) // fails first, though it sorts last
    byId('b').resolve()
    byId('a').reject(new Error('boom'))
    const result = await clearing

    expect(result.removed).toEqual(['b'])
    expect(result.failed.map((f) => f.id)).toEqual(['a', 'c'])
    expect(t.shown()).toEqual(['a:x', 'c:x', 'd:-'])
    expect(t.server()).toEqual(['a:x', 'c:x', 'd:-'])
  })

  it('waits per entry: one with a pending tick does not hold up the others', async () => {
    const t = await start([entry('a'), entry('b', true)])
    const tickA = t.tick('a', true)
    await vi.waitFor(() => expect(t.shown()).toEqual(['a:x', 'b:x']))
    const clearing = t.clear(t.tickedOnScreen())

    await vi.waitFor(() => expect(t.deletes.map((d) => d.id)).toEqual(['b']))
    t.deletes[0]!.done.resolve()
    await settle()
    expect(t.deletes).toHaveLength(1) // a still waits for its tick

    t.saves[0]!.done.resolve()
    await tickA
    await vi.waitFor(() => expect(t.deletes.map((d) => d.id)).toEqual(['b', 'a']))
    t.deletes[1]!.done.resolve()
    await clearing
    expect(t.server()).toEqual([])
    await vi.waitFor(() => expect(t.fetches()).toBe(2))
    expect(t.shown()).toEqual([])
  })

  it('does nothing more when tapped again before the list updates', async () => {
    const t = await start([entry('a', true), entry('b', true)])
    const first = t.clear(['a', 'b'])
    const again = t.clear(['a', 'b', 'a'])
    await vi.waitFor(() => expect(t.deletes).toHaveLength(2))
    await settle()
    expect(t.deletes.map((d) => d.id)).toEqual(['a', 'b']) // one delete each
    t.deletes.forEach((d) => d.done.resolve())
    const [r1, r2] = await Promise.all([first, again])

    expect(r1).toEqual({ removed: ['a', 'b'], failed: [] })
    expect(r2).toEqual({ removed: [], failed: [] })
    expect(t.server()).toEqual([])
  })

  it('can clear again once the first clear has finished', async () => {
    const t = await start([entry('a', true)])
    const first = t.clear(['a'])
    await vi.waitFor(() => expect(t.deletes).toHaveLength(1))
    t.deletes[0]!.done.reject(new Error('boom'))
    expect((await first).failed).toHaveLength(1)
    expect(t.shown()).toEqual(['a:x'])

    const second = t.clear(t.tickedOnScreen())
    await vi.waitFor(() => expect(t.deletes).toHaveLength(2))
    t.deletes[1]!.done.resolve()
    expect((await second).removed).toEqual(['a'])
    expect(t.server()).toEqual([])
  })
})
