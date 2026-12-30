// A transcript is re-read whole, so a long one costs real CPU each time. Leave a
// gap in proportion to the last read: a cheap one is unaffected, an expensive one
// stops a busy turn from re-reading back to back.
const IDLE_PER_READ = 5
const MAX_GAP_MS = 1_000

export function refetchDelay(debounceMs: number, lastReadMs: number, sinceLastReadMs: number): number {
  return Math.max(debounceMs, Math.min(MAX_GAP_MS, lastReadMs * IDLE_PER_READ) - sinceLastReadMs)
}

/**
 * Every window on a session polls at the same moments. A growing transcript is a new
 * revision each time it is looked at, and only reads of one revision are shared.
 */
export function sharedPollDelay(intervalMs: number, now = Date.now()): number {
  const untilNext = intervalMs - (now % intervalMs)
  // A timer that fired a moment early must not poll twice for one moment.
  return untilNext < intervalMs / 10 ? untilNext + intervalMs : untilNext
}
