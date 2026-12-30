// Gives back what a burst of reads left in the web server's heap once it goes quiet: the engine collects as it
// allocates, so what the last read left stays until the next one.

const LOOK_EVERY_MS = 2_000
/** Work done between two looks that still counts as quiet: polls, not reads. */
const QUIET_CPU_MS = 60
const WORTH_BYTES = 12 * 1024 * 1024

export function createIdleCollect(collect: () => void, held: () => number, cpuMs: () => number) {
  let settled = 0,
    cpu = cpuMs()
  return () => {
    const now = cpuMs(),
      quiet = now - cpu < QUIET_CPU_MS
    cpu = now
    if (!quiet || held() - settled < WORTH_BYTES) return false
    collect()
    settled = held()
    cpu = cpuMs()
    return true
  }
}

export function startIdleCollect(): void {
  const { Bun } = globalThis as { Bun?: { gc(sync: boolean): void } }
  if (!Bun) return
  const look = createIdleCollect(
    () => Bun.gc(true),
    // What a collection does not free is the allocator's to give back, and it does (MIMALLOC_PURGE_DELAY).
    () => process.memoryUsage.rss(),
    () => {
      const { user, system } = process.cpuUsage()
      return (user + system) / 1000
    },
  )
  setInterval(look, LOOK_EVERY_MS).unref()
}
