/**
 * One pace for everything a running turn tells a root component.
 *
 * A tool call changes the turn twice (it starts, it has a result), and each change reaches the root
 * from more than one store. Left alone, every store renders everything under it for every event,
 * however fast events come. Here the first event after a quiet spell goes straight through, with
 * whatever else the same tick changes; the rest of a burst is delivered together, once per interval.
 */
export function createTurnBurst(intervalMs: () => number) {
  const waiting = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  let open = false
  const pass = () => {
    last = performance.now()
    if (open) return
    open = true
    queueMicrotask(() => {
      open = false
    })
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
      if (timer === undefined && (open || due <= 1)) {
        pass()
        job()
        return
      }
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
