import { useLayoutEffect, useMemo, useRef } from 'react'

/** A callback that stays the same and always runs the newest version. */
export function useStableEvent<Args extends unknown[]>(run: (...args: Args) => void): (...args: Args) => void {
  const latest = useRef(run)
  useLayoutEffect(() => {
    latest.current = run
  })
  return useMemo(
    () =>
      (...args: Args) =>
        latest.current(...args),
    [],
  )
}
