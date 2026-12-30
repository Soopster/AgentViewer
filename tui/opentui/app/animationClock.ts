// One clock for every decoration that moves, so markers of a kind move together on one timer. What
// moves writes its own cells (cellAnimation.tsx): a step is neither a React commit nor a frame.

/** The usual step of a spinner. Periods that are multiples of it land on the same frames. */
export const ANIMATION_STEP_MS = 120
/** Beats due this close together are taken as one. */
const COALESCE_MS = 8

type Beat = { period: number; count: number; due: number; listeners: Set<() => void> }
const beats = new Map<number, Beat>()
let timer: ReturnType<typeof setTimeout> | undefined

function schedule(): void {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  if (!beats.size) return
  const due = Math.min(...[...beats.values()].map((beat) => beat.due))
  timer = setTimeout(tick, Math.max(0, due - performance.now()))
}

function tick(): void {
  const now = performance.now()
  const listeners: Array<() => void> = []
  for (const beat of beats.values()) {
    if (beat.due > now + COALESCE_MS) continue
    beat.count += 1
    beat.due = nextDue(beat.period, now + COALESCE_MS)
    listeners.push(...beat.listeners)
  }
  schedule()
  for (const notify of listeners) notify()
}

/** The next multiple of the period, so equal and related periods share instants whenever they started. */
const nextDue = (period: number, after: number): number => (Math.floor(after / period) + 1) * period

export function subscribeAnimationBeat(period: number, listener: () => void): () => void {
  let beat = beats.get(period)
  if (!beat) beats.set(period, (beat = { period, count: 0, due: nextDue(period, performance.now()), listeners: new Set() }))
  beat.listeners.add(listener)
  schedule()
  return () => {
    beat.listeners.delete(listener)
    if (beat.listeners.size || beats.get(period) !== beat) return
    beats.delete(period)
    schedule()
  }
}

/** Steps taken of a period that someone is watching. */
export const animationBeatCount = (period: number): number => beats.get(period)?.count ?? 0

/** Periods someone is watching: zero means the clock holds no timer. */
export const runningAnimationBeats = (): number => beats.size
