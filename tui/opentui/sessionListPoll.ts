import type { ProviderSelection, Session } from '../../lib/types'
import { SESSION_REFRESH_MS } from './app/timing'

// Active and inactive workspaces have independent timers. Reuse a poll
// across their phase offset without delaying explicit refreshes after edits.
export function sharedSessionListRead(read: (provider: ProviderSelection, instance?: string, poll?: boolean) => Promise<Session[]>) {
  const recent = new Map<string, { result: Promise<Session[]>; started: number; pending: boolean }>()
  return (provider: ProviderSelection, instance?: string, reuseRecent = false, poll = reuseRecent) => {
    const key = JSON.stringify([provider, instance])
    const prior = recent.get(key)
    const started = Date.now()
    if (reuseRecent && prior && (prior.pending || started - prior.started < SESSION_REFRESH_MS)) return prior.result
    const entry = { result: read(provider, instance, poll), started, pending: true }
    recent.set(key, entry)
    const forget = () => {
      if (recent.get(key) === entry) recent.delete(key)
    }
    entry.result.then(() => {
      entry.pending = false
      setTimeout(forget, Math.max(0, SESSION_REFRESH_MS - (Date.now() - started))).unref?.()
    }, forget)
    return entry.result
  }
}
