import { useMemo, useRef } from 'react'
import type { ComposerSessions, ListenerPace } from '../../../lib/composerSessions'
import { createStoredCell, type Cell } from '../cell'

/** `useComposerSessionState` for a value this component does not draw: it follows the conversation and does not render when the value changes. */
export function useComposerSessionCell<T>(store: ComposerSessions, key: string, name: string, initial: T | (() => T), pace?: ListenerPace): Cell<T> {
  const first = useRef(initial)
  return useMemo(
    () =>
      createStoredCell<T>(
        () => store.get(key, name, first.current),
        (action) => store.set(key, name, first.current, action),
        (listener) => {
          if (!pace) return store.subscribe(key, name, listener)
          const notify = () => listener()
          const stop = store.subscribe(key, name, () => pace.request(notify))
          return () => {
            stop()
            pace.cancel(notify)
          }
        },
      ),
    [store, key, name, pace],
  )
}
