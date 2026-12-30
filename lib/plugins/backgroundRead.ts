// The reads of plugin screens nobody opened: a composer strip, a chip, a corner widget.
//
// Each session has a composer of its own, so such a component is mounted again at every step down the
// session list. Two strips that read on mounting asked the plugin process 42 times in 20 steps, for a
// repository that used neither, and kept that process (28MB) alive for as long as someone browsed.
import { useCallback, useEffect, useRef, useState } from 'react'
import { sameData } from './steady'

/** Longer than a step down the session list. */
export const SETTLE_MS = 400
/** In a repository last seen without the plugin's files, the answer is almost certainly "still nothing". */
export const UNUSED_SETTLE_MS = 1_500
const KEPT = 40

/** Outlives the component: the newest answer of each plugin for each session, newest last. */
const kept = new Map<string, unknown>()
const unused = new Set<string>()
function keep(key: string, value: unknown) {
  kept.delete(key)
  kept.set(key, value)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
}
const noteUse = (place: string, used: boolean) => {
  if (used) unused.delete(place)
  else {
    if (unused.size > 200) unused.clear()
    unused.add(place)
  }
}

export type BackgroundReadOptions<T> = {
  /** The plugin's id. */
  plugin: string
  /** Where the answer holds: the repository, usually its `cwd`. */
  place: string
  /** What else it depends on, such as the session. */
  key?: string
  /** How long until the next read, given the last answer (null when it failed) and how many before it in a row were the same: wait longer for what does not change. */
  every: (value: T | null, same: number) => number
  /** Whether that place uses the plugin at all. One that does not is asked later and need not be asked often. */
  uses?: (value: T) => boolean
  /** Whether it can be seen. Nothing is read while it cannot. */
  enabled: boolean
  /** The person asked for it, by typing its command for one: read at once. */
  now?: boolean
  signal?: AbortSignal
}

/**
 * Reads for something always on screen. It waits for the selection to settle, gives the kept answer
 * meanwhile, never overlaps itself, and renders only when the answer differs. A view the person opened
 * uses `usePolledRead` (steady.ts), which reads at once.
 */
export function useBackgroundRead<T>(read: (signal: AbortSignal) => Promise<T>, options: BackgroundReadOptions<T>): { value: T | null; refresh: () => void } {
  const { plugin, place, key = '', enabled, now = false, signal } = options
  const where = `${plugin}\n${place}`,
    id = `${where}\n${key}`
  const [state, setState] = useState(() => ({ id, value: (kept.get(id) ?? null) as T | null }))
  const [asked, setAsked] = useState(0)
  const answered = useRef(0)
  const latest = useRef({ read, options })
  latest.current = { read, options }
  useEffect(() => {
    if (!enabled || !place || signal?.aborted) return undefined
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let last: { value: T } | null = null,
      same = 0
    const once = async () => {
      let value: T | null = null
      try {
        const next = (value = await latest.current.read(controller.signal))
        if (controller.signal.aborted) return
        same = last && sameData(last.value, next) ? same + 1 : 0
        last = { value: next }
        keep(id, next)
        noteUse(where, latest.current.options.uses?.(next) ?? true)
        setState((previous) => (previous.id === id && sameData(previous.value, next) ? previous : { id, value: next }))
      } catch {
        /* The last answer stays. */
      }
      if (!controller.signal.aborted) wait(latest.current.options.every(value, same))
    }
    const wait = (ms: number) => {
      timer = setTimeout(() => {
        void once()
      }, ms)
    }
    const wanted = now || asked !== answered.current
    answered.current = asked
    if (wanted) void once()
    else wait(unused.has(where) ? UNUSED_SETTLE_MS : SETTLE_MS)
    const stop = () => {
      controller.abort()
      clearTimeout(timer)
    }
    signal?.addEventListener('abort', stop, { once: true })
    return () => {
      signal?.removeEventListener('abort', stop)
      stop()
    }
  }, [id, where, place, enabled, now, asked, signal])
  const refresh = useCallback(() => setAsked((count) => count + 1), [])
  return { value: state.id === id ? state.value : ((kept.get(id) ?? null) as T | null), refresh }
}
