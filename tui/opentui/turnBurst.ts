import { liveTextFlushMs } from './app/timing'

/** A tool card may trail its event by this much while others are arriving; nobody sees it. */
export const TURN_BURST_MS = 48

/**
 * One pace for everything a running turn tells the workspace root.
 *
 * A tool call changes the turn twice (it starts, it has a result), and each change reaches the root
 * from more than one store. Left alone, every store renders the whole workspace for every event,
 * however fast events come. Here the first event after a quiet spell goes straight through, with
 * whatever else the same tick changes; the rest of a burst is delivered together, once per interval.
 */
export function createTurnBurst(intervalMs: () => number = () => Math.max(TURN_BURST_MS, liveTextFlushMs())) {
  const waiting = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  let open = false
  const pass = () => {
    last = performance.now()
    if (open) return
    open = true
    queueMicrotask(() => { open = false })
  }
  const deliver = () => {
    timer = undefined
    pass()
    const jobs = [...waiting]
    waiting.clear()
    for (const job of jobs) job()
  }
  return {
    /** Run `job` now or with the rest of the burst. Asking again before it has run asks once. */
    request(job: () => void) {
      const due = last + intervalMs() - performance.now()
      if (timer === undefined && (open || due <= 1)) { pass(); job(); return }
      waiting.add(job)
      timer ??= setTimeout(deliver, Math.max(0, due))
    },
    cancel(job: () => void) {
      waiting.delete(job)
      if (waiting.size || timer === undefined) return
      clearTimeout(timer)
      timer = undefined
    },
  }
}
export type TurnBurst = ReturnType<typeof createTurnBurst>

/** The running turn's own: one, because what it paces is renders of one root. */
export const turnBurst = createTurnBurst()
