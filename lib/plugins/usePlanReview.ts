'use client'
import { startPoll } from '../web/poll'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import type { PlanReviewService, PlanSnapshot, PlanTarget } from './planReview'
type State = { snapshot: PlanSnapshot | null; error: string | null }
const EMPTY: State = { snapshot: null, error: null }
/** Every change to a review raises its sequence. */
const unchanged = (next: PlanSnapshot, previous: PlanSnapshot | null) =>
  next.reviews === previous?.reviews ||
  (next.reviews.length === previous?.reviews.length &&
    next.reviews.every((review, i) => review.id === previous.reviews[i]!.id && review.sequence === previous.reviews[i]!.sequence))
function createEntry(service: PlanReviewService, cwd: string, target: PlanTarget | undefined, dispose: () => void) {
  let state = EMPTY,
    pending: Promise<void | false> | null = null,
    controller: AbortController | undefined,
    stop: (() => void) | undefined
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const refresh = () => {
    if (pending && !controller?.signal.aborted) return pending
    const current = new AbortController()
    controller = current
    pending = service
      .read(cwd, target, current.signal)
      .then((snapshot) => {
        if (current.signal.aborted) return
        if (!state.error && unchanged(snapshot, state.snapshot)) return false
        state = { snapshot, error: null }
        notify()
      })
      .catch((cause) => {
        if (!current.signal.aborted) {
          state = { ...state, error: cause instanceof Error ? cause.message : String(cause) }
          notify()
        }
      })
      .finally(() => {
        if (controller === current) pending = null
      })
    return pending
  }
  return {
    read: () => state,
    refresh,
    update(review: PlanSnapshot['reviews'][number]) {
      const reviews = state.snapshot?.reviews ?? []
      const previous = reviews.find((item) => item.id === review.id)
      if (previous && previous.sequence > review.sequence) return
      state = { snapshot: { reviews: [review, ...reviews.filter((item) => item.id !== review.id)] }, error: null }
      notify()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) stop = startPoll(refresh, 10_000, { maxMs: 60_000 })
      return () => {
        listeners.delete(listener)
        if (!listeners.size) {
          stop?.()
          controller?.abort()
          dispose()
        }
      }
    },
  }
}
const sources = new WeakMap<PlanReviewService, Map<string, ReturnType<typeof createEntry>>>()
export function usePlanReviews(service: PlanReviewService | undefined, cwd: string | null, target?: PlanTarget) {
  const entry = useMemo(() => {
    if (!service || !cwd) return null
    let entries = sources.get(service)
    if (!entries) {
      entries = new Map()
      sources.set(service, entries)
    }
    const key = JSON.stringify([cwd, target?.provider, target?.providerInstanceId ?? target?.provider, target?.sessionId])
    let value = entries.get(key)
    if (!value) {
      const owner = entries
      // An unwatched session keeps nothing: each snapshot holds every revision of the repository's reviews.
      value = createEntry(service, cwd, target, () => {
        owner.delete(key)
      })
      entries.set(key, value)
    }
    return value
  }, [service, cwd, target?.provider, target?.providerInstanceId, target?.sessionId])
  const subscribe = useCallback((listener: () => void) => entry?.subscribe(listener) ?? (() => {}), [entry])
  const read = useCallback(() => entry?.read() ?? EMPTY, [entry])
  const state = useSyncExternalStore(subscribe, read, () => EMPTY)
  return { ...state, refresh: entry?.refresh ?? (() => Promise.resolve()), update: entry?.update ?? (() => {}) }
}
