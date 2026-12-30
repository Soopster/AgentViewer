/**
 * When streamed text is passed on: at once after a quiet spell, and at most once per interval in a
 * burst. Models send a piece of text every 50-130ms, so waiting before each one only made every
 * piece late; the interval is for the bursts.
 */
export function createDeltaPace(flush: () => void, intervalMs: number | (() => number)) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  const run = () => {
    timer = undefined
    last = performance.now()
    flush()
  }
  return {
    /** There is text to pass on. May call `flush` before returning. */
    request() {
      if (timer !== undefined) return
      const due = last + (typeof intervalMs === 'function' ? intervalMs() : intervalMs) - performance.now()
      // Timers fire a hair early or late; within a millisecond is on time.
      if (due <= 1) run()
      else timer = setTimeout(run, due)
    },
    /** What was waiting has gone another way, or must not go at all. */
    cancel() {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    },
  }
}
