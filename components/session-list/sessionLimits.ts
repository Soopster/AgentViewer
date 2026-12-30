// Keep known limits across tab changes without polling every session.
const limits = new Map<string, number>()
let timer: ReturnType<typeof setTimeout> | undefined
function scheduleExpiry() {
  clearTimeout(timer)
  const earliest = Math.min(...limits.values())
  if (!Number.isFinite(earliest)) return
  timer = setTimeout(
    () => {
      const now = Date.now()
      for (const [key, until] of limits) if (until <= now) limits.delete(key)
      publish()
    },
    Math.min(2147483647, Math.max(0, earliest - Date.now())),
  )
}

const listeners = new Set<() => void>()
let version = 0
export const limitVersion = () => version
export function recordSessionLimit(key: string, until: number | undefined | null) {
  const next = until === undefined ? Infinity : until
  if ((limits.get(key) ?? null) === next) return
  if (next) limits.set(key, next)
  else limits.delete(key)
  publish()
}
function publish() {
  scheduleExpiry()
  version++
  for (const notify of listeners) notify()
}
export function sessionLimited(key: string) {
  return (limits.get(key) ?? 0) > Date.now()
}
export function subscribeSessionLimits(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
