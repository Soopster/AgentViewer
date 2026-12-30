// What the open transcript has used, published by the Web's message view for the
// shell overview (the Omni bar). Browser-safe, in-memory.
export type ShellUsage = { readonly sessionKey: string; readonly contextPercent?: number; readonly costUsd?: number }

let current: ShellUsage | null = null
const listeners = new Set<() => void>()
const publish = (next: ShellUsage | null) => {
  if (next?.sessionKey === current?.sessionKey && next?.contextPercent === current?.contextPercent && next?.costUsd === current?.costUsd) return
  current = next
  for (const listener of listeners) listener()
}

export const shellUsageStore = {
  get: () => current,
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  publish,
  /** Withdraws a view's reading, leaving another view's alone. */
  clear: (sessionKey: string) => {
    if (current?.sessionKey === sessionKey) publish(null)
  },
}

const stoppers = new Map<string, () => void>()
/** How the open transcript stops its own turn, which also puts queued text back in its composer. */
export const shellStopStore = {
  register(sessionKey: string, stop: () => void) {
    stoppers.set(sessionKey, stop)
    return () => {
      if (stoppers.get(sessionKey) === stop) stoppers.delete(sessionKey)
    }
  },
  /** False when no open transcript has this session. */
  run(sessionKey: string): boolean {
    const stop = stoppers.get(sessionKey)
    stop?.()
    return Boolean(stop)
  },
}
