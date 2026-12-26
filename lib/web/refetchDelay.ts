// A transcript is re-read whole, so a long one costs real CPU each time. Leave a
// gap in proportion to the last read: a cheap one is unaffected, an expensive one
// stops a busy turn from re-reading back to back.
const IDLE_PER_READ = 5
const MAX_GAP_MS = 1_000

export function refetchDelay(debounceMs: number, lastReadMs: number, sinceLastReadMs: number): number {
  return Math.max(debounceMs, Math.min(MAX_GAP_MS, lastReadMs * IDLE_PER_READ) - sinceLastReadMs)
}
