import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react'

/**
 * useState for a value that is set again and again to what it already is: from an effect that follows
 * a streaming reply, or from a frame. Setting an equal value is not free. React usually renders the
 * component once more before it can tell, and here that component is a whole window or the root.
 */
export function useDistinctState<T>(initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>]
export function useDistinctState<T>(): [T | undefined, Dispatch<SetStateAction<T | undefined>>]
export function useDistinctState<T>(initial?: T | (() => T)): [T | undefined, Dispatch<SetStateAction<T | undefined>>] {
  const [value, setValue] = useState(initial)
  const latest = useRef(value)
  const set = useCallback((action: SetStateAction<T | undefined>) => {
    const next = typeof action === 'function' ? (action as (previous: T | undefined) => T | undefined)(latest.current) : action
    if (Object.is(next, latest.current)) return
    latest.current = next
    setValue(() => next)
  }, [])
  return [value, set]
}
