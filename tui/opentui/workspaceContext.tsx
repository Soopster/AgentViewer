import { createCell, createStoredCell, type Cell } from './cell'
import { createContext, useCallback, useContext, useReducer, useMemo, useRef, useState, useLayoutEffect, useSyncExternalStore } from 'react'
import type { Dispatch, MutableRefObject, SetStateAction } from 'react'
import type { Space, SpacesController, SpacesState, WorkspaceRuntime } from './spacesStore'
export const WorkspaceViewContext = createContext('root')
export type WorkspaceContextValue = { controller: SpacesController; runtime: WorkspaceRuntime; space: Space }
export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)
/** Counts the times this workspace has come on screen. A plugin's view is keyed on it, so it mounts afresh each time, as its author expects. */
export const WorkspaceVisitContext = createContext(0)
export function useWorkspaceContext() {
  return useContext(WorkspaceContext)
}

/** The spaces as this workspace last saw them while on screen: a switch is news to the one arriving, not to the one it leaves. */
export function useSpacesState({ controller, runtime }: WorkspaceContextValue): SpacesState {
  const seen = useRef<SpacesState | null>(null)
  const read = () => (seen.current && controller.activeWorkspace()?.id !== runtime.workspace.id ? seen.current : (seen.current = controller.getSnapshot()))
  return useSyncExternalStore(controller.subscribe, read, read)
}
/** Setters capture the owning runtime, so late callbacks cannot write into another tab. */
function useOwnedState<T>(runtime: WorkspaceRuntime | undefined, key: string, initial: T | (() => T), persist: boolean): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState(() => ({
    runtime,
    key,
    value: runtime ? runtime.get(key, initial, persist) : typeof initial === 'function' ? (initial as () => T)() : initial,
  }))
  const value = state.runtime === runtime && state.key === key ? state.value : runtime ? runtime.get(key, initial, persist) : state.value
  const drawn = useRef(value)
  drawn.current = value
  useLayoutEffect(() => {
    if (!runtime) return
    const update = () => {
      const next = runtime.get(key, initial, persist)
      // Every hook asks on mount and when its workspace is shown again; even an equal answer would render the owner once.
      if (Object.is(drawn.current, next)) return
      setState((previous) =>
        previous.runtime === runtime && previous.key === key && Object.is(previous.value, next) ? previous : { runtime, key, value: next },
      )
    }
    update()
    return runtime.subscribe(key, update)
  }, [runtime, key])
  const set = useCallback(
    (action: SetStateAction<T>) => {
      if (runtime) {
        const before = runtime.get(key, initial, persist)
        runtime.set(key, action)
        const next = runtime.get(key, initial, persist)
        // Whoever stored the value already told this component; an equal state update still renders it once.
        if (Object.is(before, next)) return
        setState((previous) =>
          previous.runtime === runtime && previous.key === key && Object.is(previous.value, next) ? previous : { runtime, key, value: next },
        )
      } else setState((previous) => ({ runtime, key, value: typeof action === 'function' ? (action as (value: T) => T)(previous.value) : action }))
    },
    [runtime, key],
  )
  return [value, set]
}
export function useWorkspaceState<T>(key: string, initial: T | (() => T), persist = true): [T, Dispatch<SetStateAction<T>>] {
  const context = useWorkspaceContext()
  const namespace = useContext(WorkspaceViewContext)
  return useOwnedState(context?.runtime, namespace === 'root' ? key : `${namespace}:${key}`, initial, persist)
}
export function useAppState<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  return useOwnedState(useWorkspaceContext()?.controller.preferences, key, initial, false)
}
function useOwnedCell<T>(runtime: WorkspaceRuntime | undefined, key: string, initial: T | (() => T), persist: boolean): Cell<T> {
  const first = useRef(initial)
  return useMemo(() => {
    if (!runtime) return createCell(first.current)
    return createStoredCell<T>(
      () => runtime.get(key, first.current, persist),
      // Reading first stores the initial value, which an updater is given.
      (action) => {
        runtime.get(key, first.current, persist)
        runtime.set(key, action)
      },
      (listener) => runtime.subscribe(key, listener),
    )
  }, [runtime, key, persist])
}
/** `useWorkspaceState` for a value this component does not draw: same storage, and it does not render when it changes. */
export function useWorkspaceCell<T>(key: string, initial: T | (() => T), persist = true): Cell<T> {
  const context = useWorkspaceContext()
  const namespace = useContext(WorkspaceViewContext)
  return useOwnedCell(context?.runtime, namespace === 'root' ? key : `${namespace}:${key}`, initial, persist)
}
/** `useAppState`, likewise. */
export function useAppCell<T>(key: string, initial: T | (() => T)): Cell<T> {
  return useOwnedCell(useWorkspaceContext()?.controller.preferences, key, initial, false)
}
export function useWorkspaceRef<T>(key: string, initial: T, persist = false): MutableRefObject<T> {
  const context = useWorkspaceContext()
  const local = useRef(initial)
  if (!context) return local
  return context.runtime.get(`ref:${key}`, () => ({ current: initial }), persist)
}
export function workspaceStorageKey(workspaceId: string | undefined, sessionKey: string): string {
  return workspaceId ? `workspace:${workspaceId}:${sessionKey}` : sessionKey
}

export type QuietWorkspaceState = {
  /** The current value, read from the workspace on every call. */
  read: () => string
  /** Store a value. The caller re-renders only when `render` is true. */
  write: (value: string, render: boolean) => void
  /** Notified (in a microtask) when the stored value changes; for external-store subscribers. */
  subscribe: (listener: () => void) => () => void
}
const NO_UNSUBSCRIBE = () => {}
/**
 * A workspace string that is read rather than subscribed to. useWorkspaceState re-renders its
 * owner on every change, which for the composer draft meant the whole root once per keystroke.
 * Here the owner decides: a keystroke that changes nothing it draws writes quietly, and the few
 * things that do change per key (the character count) subscribe on their own.
 * It is still read on every render, so a workspace switch or any other render shows the current value.
 */
export function useQuietWorkspaceState(key: string, initial: string): QuietWorkspaceState {
  const context = useWorkspaceContext()
  const namespace = useContext(WorkspaceViewContext)
  const runtime = context?.runtime
  const fullKey = namespace === 'root' ? key : `${namespace}:${key}`
  const local = useRef(initial)
  const [, rerender] = useReducer((count: number) => count + 1, 0)
  const read = useCallback(() => (runtime ? (runtime.get(fullKey, initial, true) as string) : local.current), [runtime, fullKey, initial])
  const drawn = useRef('')
  drawn.current = read()
  const write = useCallback(
    (value: string, render: boolean) => {
      if (runtime) runtime.set(fullKey, value)
      else local.current = value
      // Leaving a workspace commits its draft; one already drawn has nothing to show.
      if (render && value !== drawn.current) rerender()
    },
    [runtime, fullKey],
  )
  const subscribe = useCallback((listener: () => void) => (runtime ? runtime.subscribe(fullKey, listener) : NO_UNSUBSCRIBE), [runtime, fullKey])
  return { read, write, subscribe }
}
