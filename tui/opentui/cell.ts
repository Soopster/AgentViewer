// State that belongs to one part of the screen, held outside React.
//
// The workspace root is one component with the whole app under it, so anything kept there as state
// renders everything: a letter typed in the command palette used to spend 95% of its time on parts that do not show it.
// A cell is made by whoever owns it (the root may), and only the components that draw it subscribe.
//
// In the root: make it with `useCell`, hand the cell itself to the component that draws it, and `get()`
// it in handlers and effects. Reading it while rendering the root is the mistake: nothing would tell the root
// it had changed. A value the root does draw from stays state.
import { sameData } from '../../lib/plugins/steady'
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DependencyList,
  type EffectCallback,
  type ReactNode,
  type SetStateAction,
} from 'react'

export type Cell<T> = {
  get: () => T
  /** Same calls as a `useState` setter; the new value can be read at once. Setting an equal value tells nobody. */
  set: (action: SetStateAction<T>) => void
  subscribe: (listener: () => void) => () => void
}

// While the root renders, a plain `get()` is that mistake; the tests turn it into an error.
let rootRendering = false
let guarded = false
export function guardRootReads(on = true): void {
  guarded = on
}
export function markRootRender(rendering: boolean): void {
  rootRendering = rendering
}

// What the read under way said it is worked out from. A cell it reads and does not name would leave it out of date
// when that cell changes, which nothing on the screen would explain; the tests make it an error too.
let named: ReadonlySet<unknown> | null = null

function naming<T>(cells: readonly Readable[], read: () => T): T {
  if (!guarded) return read()
  const outer = named
  named = new Set(cells.flatMap((cell) => [cell, ...(origins.get(cell) ?? [])]).map((cell) => (cell as Watched).get))
  try {
    return read()
  } finally {
    named = outer
  }
}

function checkRead(get: unknown, starts?: readonly Watched[]): void {
  if (guarded && named && !named.has(get) && !(starts?.length && starts.every((start) => named!.has(start.get)))) {
    throw new Error('A cell was read that the code reading it does not list, so it would not hear of a change. Add it to the list.')
  }
  if (guarded && rootRendering)
    throw new Error('A cell was read while the workspace root rendered. Give the cell to the component that draws it, or read it with useDerived.')
}

/** A cell over a value kept somewhere else (the workspace, the app's preferences). */
export function createStoredCell<T>(read: () => T, set: Cell<T>['set'], subscribe: Cell<T>['subscribe']): Cell<T> {
  const get = () => {
    checkRead(get)
    return naming([], read)
  }
  return { get, set, subscribe }
}

export function createCell<T>(initial: T | (() => T)): Cell<T> {
  let value = typeof initial === 'function' ? (initial as () => T)() : initial
  const listeners = new Set<() => void>()
  const get = () => {
    checkRead(get)
    return value
  }
  return {
    get,
    set: (action) => {
      const next = typeof action === 'function' ? (action as (previous: T) => T)(value) : action
      if (Object.is(next, value)) return
      value = next
      for (const listener of [...listeners]) listener()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** A cell this component owns. It does not render when the cell changes. */
export function useCell<T>(initial: T | (() => T)): Cell<T>
export function useCell<T = undefined>(): Cell<T | undefined>
export function useCell<T>(initial?: T | (() => T)): Cell<T | undefined> {
  return useState(() => createCell<T | undefined>(initial))[0]
}

/** `useCell` for data read again and again (a poll): the same data keeps the value it had, and tells nobody. */
export function useSteadyCell<T>(initial: T): Cell<T> {
  return useState(() => {
    const cell = createCell<T>(initial)
    const set: Cell<T>['set'] = (action) =>
      cell.set((previous) => {
        const next = typeof action === 'function' ? (action as (previous: T) => T)(previous) : action
        return sameData(previous, next) ? previous : next
      })
    return { ...cell, set }
  })[0]
}

/** The cell's value, for the component that draws it. */
export function useCellValue<T>(cell: Pick<Cell<T>, 'get' | 'subscribe'>): T {
  return useDerived([cell], cell.get)
}

type Readable = Pick<Cell<unknown>, 'subscribe'>
type Watched = { get: () => unknown; subscribe: Readable['subscribe'] }

/**
 * Part of a component's output that is drawn from cells: it renders when one of them changes and the
 * component around it does not. `children` reads them with `get()`.
 */
export function Drawn({ from, children }: { from: readonly Watched[]; children: () => ReactNode }): ReactNode {
  const changes = useRef({ values: [] as unknown[], count: 0 })
  useDerived(from, () => {
    const values = from.map((cell) => cell.get())
    const last = changes.current
    if (values.length !== last.values.length || values.some((value, index) => !Object.is(value, last.values[index])))
      changes.current = { values, count: last.count + 1 }
    return changes.current.count
  })
  return naming(from, children)
}

/** `Drawn`, for code that is not JSX. */
export function drawn(from: readonly Watched[], children: () => ReactNode): ReactNode {
  return createElement(Drawn, { from, children })
}

/**
 * An effect over cells. A cell changes ahead of the render its caller also asked for, so the effect may see
 * the previous render: a request that must be answered once, with both, belongs in state. `alsoOn` names
 * what else runs it, for an effect that is right to run again (one that publishes or saves what is current).
 */
export function useCellEffect(cells: readonly Watched[], effect: EffectCallback, alsoOn: DependencyList = []): void {
  const latest = useRef(effect)
  useLayoutEffect(() => {
    latest.current = effect
  })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => watchCells(cells, latest), [...cells, ...alsoOn])
}

// On its own so that what stays subscribed does not hold the render that started it (see `useStableEvent`).
function watchCells(cells: readonly Watched[], latest: { current: EffectCallback }): () => void {
  let stopped = false
  let queued = false
  let seen = cells.map((cell) => cell.get())
  let cleanup = latest.current()
  // Once for everything the caller sets, after it is done.
  const changed = () => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (stopped) return
      const now = cells.map((cell) => cell.get())
      if (now.every((value, index) => Object.is(value, seen[index]))) return
      seen = now
      cleanup?.()
      cleanup = latest.current()
    })
  }
  const stops = cells.map((cell) => cell.subscribe(changed))
  return () => {
    stopped = true
    for (const stop of stops) stop()
    cleanup?.()
  }
}

/**
 * One fact worked out from cells, for a component that needs only that: how many rows a list takes, whether
 * anything is typed. It renders when the answer differs, not when a cell does. `read` must return a primitive,
 * or the same object while nothing it depends on changed.
 */
export function useDerived<T>(cells: readonly Readable[], read: () => T): T {
  const held = useRef(cells)
  if (held.current.length !== cells.length || held.current.some((cell, index) => cell !== cells[index])) held.current = cells
  const current = held.current
  const subscribe = useSubscribeAll(current)
  const snapshot = () => unguarded(() => naming(cells, read))
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** `useDerived` for a small collection made anew each time (which open tabs are busy): the same entries count as no change. */
export function useDerivedData<T>(cells: readonly Readable[], read: () => T): T {
  const last = useRef<{ value: T } | null>(null)
  return useDerived(cells, () => {
    const value = read()
    if (!last.current || !sameEntries(last.current.value, value)) last.current = { value }
    return last.current.value
  })
}

function sameEntries(a: unknown, b: unknown, depth?: number): boolean {
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((entry) => b.has(entry))
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([key, value]) => b.has(key) && Object.is(b.get(key), value))
  return sameData(a, b, depth)
}

export type ReadableCell<T> = Pick<Cell<T>, 'get' | 'subscribe'>

// Where each worked-out cell's value starts from: the cells that are set. Checking and watching those, rather than
// the cells in between, keeps a long chain as cheap as a short one however often its parts meet again.
const origins = new WeakMap<object, readonly Watched[]>()

/** How far into a rebuilt value to look for a difference: a list of rows, each a small record. */
const REBUILT_DEPTH = 3

type Derivation<T> = {
  cell: ReadableCell<T>
  /** Works the value out again from new inputs. Kept when it comes out the same; otherwise the value a new cell starts with. */
  renew: (cells: readonly Watched[], read: () => T, starts: readonly Watched[]) => { kept: true } | { kept: false; value?: { value: T } }
  /** The same reading, from the newest render. */
  refresh: (read: () => T) => void
  /** Another cell took its place: from here on it answers with that one's value and holds nothing itself. */
  retire: (current: () => T) => void
  /** `cell.get`, without the checks. */
  value: () => T
}

/**
 * A value worked out from cells, kept until one of them changes. `deps` are what `read` uses from the render.
 *
 * A change of `deps` that alters the value is a new cell, so whoever watches it hears of that too. One that does not
 * leaves the same cell holding the same object. Every step of a chain makes a new list out of the one before it, so
 * without this a changed selection at its head rendered every row of the rail at its end.
 *
 * `read` holds the render it was made in, and that render holds the cells there were then. Kept as made, each cell
 * held an older render whose cells held older ones, back to the first: 2GB after browsing forty long sessions. So a cell
 * takes the newest `read` on every render, and one that has been replaced lets go of its own.
 */
export function useDerivedCell<T>(cells: readonly Watched[], read: () => T, deps: DependencyList): ReadableCell<T> {
  const held = useRef<Derivation<T> | null>(null)
  const derivation = useMemo(() => {
    const starts = [...new Set(cells.flatMap((cell) => origins.get(cell) ?? [cell]))]
    const last = held.current
    const renewed = last?.renew(cells, read, starts)
    if (!renewed?.kept) {
      held.current = derive(cells, read, starts, renewed?.value)
      last?.retire(currentValue(held as { current: Derivation<T> }))
    }
    return held.current!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...cells, ...deps])
  derivation.refresh(read)
  return derivation.cell
}

function currentValue<T>(held: { current: Derivation<T> }): () => T {
  return () => held.current.value()
}

function derive<T>(cells: readonly Watched[], read: () => T, starts: readonly Watched[], first?: { value: T }): Derivation<T> {
  const readStarts = () => starts.map((start) => naming(starts, start.get))
  const readCells = () => cells.map((source) => naming(cells, source.get))
  let from: unknown[] | null = null
  let started: unknown[] = []
  let value: T
  // Nobody watches it or has asked since it was last worked out: a new input is no reason to work it out for nobody.
  let asked = false
  let watchers = 0
  let successor: (() => T) | null = null
  if (first) {
    value = first.value
    unguarded(() => {
      started = readStarts()
      from = readCells()
    })
  }
  const get = () => {
    checkRead(get, starts)
    return current()
  }
  const current = (): T => {
    if (successor) return successor()
    asked = true
    if (from && starts.every((start, index) => Object.is(naming(starts, start.get), started[index]))) return value
    started = readStarts()
    const now = readCells()
    if (!from || now.some((entry, index) => !Object.is(entry, from![index]))) {
      const next = naming(cells, read)
      if (!from || !sameEntries(value, next, REBUILT_DEPTH)) value = next
      from = now
    }
    return value
  }
  const cell: ReadableCell<T> = {
    get,
    subscribe: (listener) => {
      const stops = starts.map((start) => start.subscribe(listener))
      watchers++
      return () => {
        watchers--
        for (const stop of stops) stop()
      }
    },
  }
  origins.set(cell, starts)
  return {
    cell,
    renew: (nextCells, nextRead, nextStarts) => {
      if (!(asked || watchers) || !from) return { kept: false }
      const next = unguarded(() => naming(nextCells, nextRead))
      const same = sameEntries(value, next, REBUILT_DEPTH)
      // Watchers are attached to the cells it starts from, so other ones need a new cell even for the same value.
      if (!same || nextStarts.length !== starts.length || nextStarts.some((start, index) => start !== starts[index]))
        return { kept: false, value: { value: same ? value : next } }
      cells = nextCells
      read = nextRead
      asked = false
      unguarded(() => {
        started = readStarts()
        from = readCells()
      })
      return { kept: true }
    },
    refresh: (nextRead) => {
      if (!successor) read = nextRead
    },
    retire: (next) => {
      successor = next
      cells = []
      read = next
      started = []
      from = null
      value = undefined as T
    },
    value: current,
  }
}

/**
 * `useDerivedCell` for a value handed to many components and rebuilt from more than shows in it: the cell is the
 * same one for good, and it tells them only when the data differs.
 */
export function useSteadyDerivedCell<T>(cells: readonly Watched[], read: () => T, deps: DependencyList): ReadableCell<T> {
  const source = useDerivedCell(cells, read, deps)
  const steady = useState(() => createCell<T>(() => unguarded(source.get)))[0]
  useLayoutEffect(() => {
    const follow = () =>
      steady.set((held) => {
        const next = source.get()
        return sameData(held, next) ? held : next
      })
    follow()
    return source.subscribe(follow)
  }, [source, steady])
  return steady
}

function unguarded<T>(read: () => T): T {
  const was = rootRendering
  rootRendering = false
  try {
    return read()
  } finally {
    rootRendering = was
  }
}

function useSubscribeAll(cells: readonly Readable[]): Cell<unknown>['subscribe'] {
  const made = useRef<{ cells: readonly Readable[]; subscribe: Cell<unknown>['subscribe'] } | null>(null)
  if (made.current?.cells !== cells) {
    made.current = {
      cells,
      subscribe: (listener) => {
        const stops = cells.map((cell) => cell.subscribe(listener))
        return () => {
          for (const stop of stops) stop()
        }
      },
    }
  }
  return made.current.subscribe
}
