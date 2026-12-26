/**
 * Runs the first call for a key at once, then at most one per interval: calls in
 * between collapse into a single trailing run of the newest one.
 */
export function createTrailingPace(intervalMs: number) {
  const slots = new Map<string, { timer: ReturnType<typeof setTimeout>; next?: () => Promise<void> }>()
  const open = (key: string) => {
    const timer = setTimeout(() => {
      const next = slots.get(key)?.next
      slots.delete(key)
      if (next) void run(key, next)
    }, intervalMs)
    timer.unref?.()
    slots.set(key, { timer })
  }
  const run = async (key: string, task: () => Promise<void>): Promise<void> => {
    const slot = slots.get(key)
    if (slot) {
      slot.next = task
      return
    }
    open(key)
    await task()
  }
  const cancel = (matches: (key: string) => boolean) => {
    for (const [key, slot] of slots) {
      if (!matches(key)) continue
      clearTimeout(slot.timer)
      slots.delete(key)
    }
  }
  return { run, cancel }
}
