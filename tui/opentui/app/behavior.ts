import type { ViewAnimationSpeed, ViewDoubleClick, ViewNotifyAfter, ViewOpenDelay, ViewPollRate, ViewPrefetch, ViewSpec } from '../../viewSpec'
import { DETAIL_OPEN_DELAY_MS, NEIGHBOR_PREFETCH_RADIUS, NOTIFY_AFTER_MS, REATTACH_POLL_MS, COMPOSER_GIT_SUMMARY_POLL_MS } from './timing'
import { DOUBLE_CLICK_MS } from './layoutConstants'

// What a view may tune about how the app reads ahead, polls and animates. Module state, written in the
// root's render like the other view-driven settings: the consumers are timers and effects far from the
// root, which read the value when they start (or at each tick) rather than re-rendering for it.
type Behavior = Pick<ViewSpec, 'prefetch' | 'openDelay' | 'idleTickerSpeed' | 'workingSpeed' | 'doubleClick' | 'notifyAfter' | 'gitPoll' | 'livePoll'>
let current: Behavior = {
  prefetch: 'next',
  openDelay: 'default',
  idleTickerSpeed: 'default',
  workingSpeed: 'default',
  doubleClick: 'default',
  notifyAfter: 'default',
  gitPoll: 'default',
  livePoll: 'default',
}
const listeners = new Set<() => void>()
export function setBehavior(next: Behavior): void {
  if (Object.keys(current).every((key) => current[key as keyof Behavior] === next[key as keyof Behavior])) return
  current = { ...next }
  for (const listener of listeners) listener()
}
/** Called when a setting changes, so a running timer can pick up its new period. */
export function onBehaviorChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const PREFETCH: Record<ViewPrefetch, number> = { off: 0, next: 1, near: 1, default: NEIGHBOR_PREFETCH_RADIUS }
const OPEN_DELAY: Record<ViewOpenDelay, number> = { instant: 0, default: DETAIL_OPEN_DELAY_MS, patient: 200 }
const SPEED_FACTOR: Record<ViewAnimationSpeed, number> = { slow: 2, default: 1, fast: 0.5 }
const DOUBLE_CLICK: Record<ViewDoubleClick, number> = { quick: 250, default: DOUBLE_CLICK_MS, relaxed: 600 }
const NOTIFY_AFTER: Record<ViewNotifyAfter, number> = { never: Infinity, '4s': 4000, default: NOTIFY_AFTER_MS, '30s': 30_000, '2m': 120_000 }
const LIVE_POLL: Record<ViewPollRate, number> = { fast: 700, default: REATTACH_POLL_MS, slow: 3000 }
const GIT_POLL: Record<ViewPollRate, number> = { fast: 2500, default: COMPOSER_GIT_SUMMARY_POLL_MS, slow: 15_000 }

export const prefetchRadius = (): number => PREFETCH[current.prefetch]
/** Only the session being moved towards, kept on disk rather than in memory. */
export const prefetchesNextOnly = (): boolean => current.prefetch === 'next'
export const openDelayMs = (): number => OPEN_DELAY[current.openDelay]
/** Scales an animation period: `slow` doubles it, `fast` halves it. */
export const idleTickerPeriod = (ms: number): number => Math.round(ms * SPEED_FACTOR[current.idleTickerSpeed])
export const workingPeriod = (ms: number): number => Math.round(ms * SPEED_FACTOR[current.workingSpeed])
export const doubleClickMs = (): number => DOUBLE_CLICK[current.doubleClick]
export const notifyAfterMs = (): number => NOTIFY_AFTER[current.notifyAfter]
export const livePollMs = (): number => LIVE_POLL[current.livePoll]
export const gitPollMs = (): number => GIT_POLL[current.gitPoll]
