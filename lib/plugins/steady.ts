// Keeps plugin code from rendering when nothing it shows has changed. Every host that mounts a
// plugin's component goes through `steady`, so a plugin gets this without doing anything
// (scripts/pluginBoundarySmoke.ts refuses a host that does not), and core components use it too.
// Renderer-neutral: the terminal and the Web share it.
import { createElement, memo, useCallback, useEffect, useRef, useState, type ComponentType, type Dispatch, type ReactElement, type SetStateAction } from 'react'

const isRecord = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || '$$typeof' in value || 'current' in value) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** Whether two values hold the same plain data. Anything else (functions, class instances, elements, refs) must be the same object. */
export function sameData(a: unknown, b: unknown, depth = 12): boolean {
  if (Object.is(a, b)) return true
  if (depth <= 0) return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((entry, index) => sameData(entry, b[index], depth - 1))
  if (!isRecord(a) || !isRecord(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key], depth - 1))
}

/** Deep enough for a `services` object holding a small record of its own, and no deeper: this runs on every render of the parent. */
const PROP_DEPTH = 2
type AnyFunction = (...args: unknown[]) => unknown

export type SteadyComponent<Props> = (props: Props) => ReactElement | null
const wrapped = new WeakMap<object, ComponentType<never>>()

/**
 * The component, rendered only when its props differ in value.
 *
 * - `events` names the callback props. Each keeps one identity and calls the parent's latest, so a
 *   callback written inline no longer renders the component. Name only props that are called later
 *   (a click, a key), never one called while rendering: a new one would not be noticed.
 * - A small record rebuilt with the same contents (`services`, a session's identity) counts as unchanged.
 *
 * One component always gives the same wrapper (its first `events` stand), so a host may call this while rendering.
 */
export function steady<Props extends object>(View: ComponentType<Props>, events: readonly (keyof Props & string)[] = []): SteadyComponent<Props> {
  const known = wrapped.get(View)
  if (known) return known as unknown as SteadyComponent<Props>
  const Inner = memo(View) as unknown as ComponentType<Record<string, unknown>>
  const names = new Set<string>(events)
  function Steady(props: Props) {
    const held = useRef<Held | null>(null)
    held.current ??= createHeld()
    return createElement(Inner, held.current.settle(props as Record<string, unknown>, names))
  }
  Steady.displayName = 'Steady'
  wrapped.set(View, Steady as unknown as ComponentType<never>)
  return Steady
}

type Held = ReturnType<typeof createHeld>
// Made outside the component, so a kept callback holds only the parent's latest one and not the render it was made in.
function createHeld() {
  let previous: Record<string, unknown> = {}
  const latest = new Map<string, AnyFunction>()
  const stable = new Map<string, AnyFunction>()
  return {
    settle(props: Record<string, unknown>, events: ReadonlySet<string>): Record<string, unknown> {
      const next: Record<string, unknown> = {}
      for (const name in props) {
        const value = props[name]
        if (typeof value === 'function' && events.has(name)) {
          latest.set(name, value as AnyFunction)
          let call = stable.get(name)
          if (!call) stable.set(name, (call = (...args) => latest.get(name)!(...args)))
          next[name] = call
        } else next[name] = name in previous && sameData(previous[name], value, PROP_DEPTH) ? previous[name] : value
      }
      previous = next
      return next
    },
  }
}

/** The value from an earlier render while it holds the same data and `epoch` is the same: for a value many components are given, assembled from more inputs than show in it. */
export function useSteadyValue<T>(value: T, epoch?: unknown): T {
  const held = useRef({ value, epoch })
  if (!Object.is(held.current.epoch, epoch) || !sameData(held.current.value, value)) held.current = { value, epoch }
  return held.current.value
}

/** `useState` for data read again and again: setting equal data keeps the old value and renders nothing. */
export function useSteadyState<T>(initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initial)
  const latest = useRef(value)
  const set = useCallback((action: SetStateAction<T>) => {
    const next = typeof action === 'function' ? (action as (previous: T) => T)(latest.current) : action
    if (sameData(latest.current, next)) return
    latest.current = next
    setValue(() => next)
  }, [])
  return [value, set]
}

/**
 * Reads something now and every `every` milliseconds, and renders only when the answer differs.
 * It stops while `enabled` is false (pass whether the view is on screen), and a slow read is never
 * overlapped. `refresh` reads again at once. A new `key` drops the old answer; a failed read keeps it.
 */
export function usePolledRead<T>(
  read: (signal: AbortSignal) => Promise<T>,
  {
    every,
    enabled = true,
    key = '',
    onError,
  }: {
    every: number
    enabled?: boolean
    key?: string
    onError?: (error: unknown) => void
  },
): { value: T | null; error: string | null; refresh: () => Promise<void> } {
  const [state, setState] = useSteadyState<{ key: string; value: T | null; error: string | null }>({ key, value: null, error: null })
  const now = useRef({ read, onError })
  now.current = { read, onError }
  const running = useRef<(() => Promise<void>) | null>(null)
  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let reading: Promise<void> | null = null
    let again = false
    const once = async () => {
      clearTimeout(timer)
      do {
        again = false
        try {
          const value = await now.current.read(controller.signal)
          if (!controller.signal.aborted) setState({ key, value, error: null })
        } catch (error) {
          if (controller.signal.aborted) return
          setState((previous) => ({ key, value: previous.key === key ? previous.value : null, error: error instanceof Error ? error.message : String(error) }))
          now.current.onError?.(error)
        }
      } while (again && !controller.signal.aborted)
      if (!controller.signal.aborted)
        timer = setTimeout(() => {
          void start()
        }, every)
    }
    // Asked for during a read, another follows it: the one under way may have started before the change.
    const start = () =>
      reading
        ? ((again = true), reading)
        : (reading = once().finally(() => {
            reading = null
          }))
    running.current = start
    void start()
    return () => {
      controller.abort()
      clearTimeout(timer)
      if (running.current === start) running.current = null
    }
  }, [enabled, every, key, setState])
  const refresh = useCallback(() => running.current?.() ?? Promise.resolve(), [])
  return state.key === key ? { value: state.value, error: state.error, refresh } : { value: null, error: null, refresh }
}
