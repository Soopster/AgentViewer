import { useCallback, useEffect, useRef, useState } from 'react'
import type { Client } from '../api/client'

type Remote<T> = { path: string | null; data: T | null; error: string | null; loading: boolean }

/** One read from a computer; none while the path is null. What was read stays on screen while it is read again, or when that fails. */
export function useRemote<T>(client: Client, path: string | null) {
  const [held, setHeld] = useState<Remote<T>>({ path, data: null, error: null, loading: true })
  const run = useRef(0)
  const reload = useCallback(() => {
    const mine = ++run.current
    if (path === null) {
      setHeld({ path, data: null, error: null, loading: false })
      return
    }
    setHeld((before) => ({ path, data: before.path === path ? before.data : null, error: null, loading: true }))
    client.json<T>(path, { timeoutMs: 90_000 }).then(
      (data) => {
        if (mine === run.current) setHeld({ path, data, error: null, loading: false })
      },
      (reason: unknown) => {
        if (mine === run.current) setHeld((before) => ({ ...before, error: reason instanceof Error ? reason.message : String(reason), loading: false }))
      },
    )
  }, [client, path])
  useEffect(() => {
    reload()
    return () => {
      run.current += 1
    }
  }, [reload])
  return { data: held.path === path ? held.data : null, error: held.error, loading: held.loading, reload }
}
