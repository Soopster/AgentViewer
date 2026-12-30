'use client'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { ProofService, ProofSnapshot } from './proof'
type State = { snapshot: ProofSnapshot | null; error: string | null }
type Entry = ReturnType<typeof createEntry>
const sources = new WeakMap<ProofService, Map<string, Entry>>()
// A running check is worth watching closely; otherwise each poll is a process spawn for nothing.
const ACTIVE_POLL_MS = 5000,
  IDLE_POLL_MS = 30_000,
  WIDGET_POLL_MS = 90_000
const EMPTY: State = { snapshot: null, error: null }
// A subscriber arriving within this of the last answer is served it. A TUI workspace switch unmounts
// every subscriber and mounts new ones; each read is a process launch (slow to create on Windows).
const REUSE_MS = 10_000
function createEntry(service: ProofService, cwd: string) {
  let state = EMPTY,
    timer: ReturnType<typeof setTimeout> | undefined,
    controller: AbortController | null = null
  let pending: Promise<void> | null = null
  let readAt = 0
  const listeners = new Map<() => void, boolean>()
  const hasOpenView = () => [...listeners.values()].includes(false)
  const schedule = () => {
    clearTimeout(timer)
    if (!listeners.size || (typeof document !== 'undefined' && document.hidden)) return
    const running = state.snapshot?.runs.some((run) => !run.finishedAt)
    timer = setTimeout(
      () => {
        void refresh()
      },
      running ? ACTIVE_POLL_MS : hasOpenView() ? IDLE_POLL_MS : WIDGET_POLL_MS,
    )
  }
  const refresh = (): Promise<void> => {
    if (pending && !controller?.signal.aborted) return pending
    const request = new AbortController()
    controller = request
    const previous = JSON.stringify(state)
    pending = service
      .read(cwd, request.signal)
      .then((snapshot) => {
        if (!request.signal.aborted) {
          state = { snapshot, error: null }
          readAt = Date.now()
        }
      })
      .catch((error) => {
        if (!request.signal.aborted) {
          const message = String(error instanceof Error ? error.message : error)
          state = { snapshot: state.snapshot ? { ...state.snapshot, fingerprint: null, fingerprintError: message } : null, error: message }
          readAt = Date.now()
        }
      })
      .finally(() => {
        if (controller !== request) return
        pending = null
        if (request.signal.aborted) return
        if (JSON.stringify(state) !== previous) for (const listener of listeners.keys()) listener()
        schedule()
      })
    return pending
  }
  const onVisibility = () => {
    if (document.hidden) clearTimeout(timer)
    else void refresh()
  }
  return {
    read: () => state,
    refresh,
    subscribe(listener: () => void, ambient: boolean) {
      const first = listeners.size === 0
      const opening = !ambient && !hasOpenView()
      listeners.set(listener, ambient)
      if (first && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      const fresh = !pending && readAt > 0 && Date.now() - readAt < REUSE_MS
      if (((first && !fresh) || opening) && (typeof document === 'undefined' || !document.hidden)) void refresh()
      else if (first && !pending) schedule()
      return () => {
        listeners.delete(listener)
        if (listeners.size) {
          schedule()
          return
        }
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
        clearTimeout(timer)
        // The answer and a read in flight are kept for the next subscriber: aborting killed the read
        // mid-launch, and the remount that follows a workspace switch started another.
      }
    },
  }
}
export function useProof(service: ProofService | undefined, cwd: string | null, ambient = false) {
  const entry = useMemo(() => {
    if (!service || !cwd) return null
    let repos = sources.get(service)
    if (!repos) {
      repos = new Map()
      sources.set(service, repos)
    }
    let next = repos.get(cwd)
    if (!next) {
      next = createEntry(service, cwd)
      repos.set(cwd, next)
    }
    return next
  }, [service, cwd])
  const subscribe = useCallback((listener: () => void) => entry?.subscribe(listener, ambient) ?? (() => {}), [entry, ambient])
  const read = useCallback(() => entry?.read() ?? EMPTY, [entry])
  const state = useSyncExternalStore(subscribe, read, () => EMPTY)
  return { ...state, refresh: entry?.refresh ?? (() => Promise.resolve()) }
}
