import { useCallback, useRef, useSyncExternalStore } from 'react'
import { modAppStore, type ModAppSnapshot } from './modApp'
import { sameData } from './steady'

/**
 * One part of the app snapshot (the selected session, the folder), rendering only when that part differs.
 * The whole snapshot changes with every selection and every session's activity, so never subscribe to all of it.
 */
export function useAppValue<T>(select: (app: ModAppSnapshot) => T): T {
  const choose = useRef(select)
  choose.current = select
  const held = useRef<{ value: T } | null>(null)
  const read = useCallback(() => {
    const value = choose.current(modAppStore.getSnapshot())
    if (!held.current || !sameData(held.current.value, value)) held.current = { value }
    return held.current.value
  }, [])
  return useSyncExternalStore(modAppStore.subscribe, read, read)
}
