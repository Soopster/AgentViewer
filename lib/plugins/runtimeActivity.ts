import { isAgentProvider } from '../provider'
import { sessionIdentityKey } from '../sessionIdentity'
import type { PluginSessionActivity, PluginWaiting } from './application'
import type { PluginSessionRef } from './bookmarks'
import { extractPendingPermissions, type PendingPermission } from '../permissions'

/** Normalize the shared runtime endpoint without conflating configured accounts. */
export function pluginRuntimeActivity(value: unknown): ReadonlyMap<string, PluginSessionActivity> {
  const result = new Map<string, PluginSessionActivity>()
  if (!value || typeof value !== 'object') throw new Error('Invalid runtime activity response')
  const data = value as Record<string, unknown>
  if (!Array.isArray(data.running) || !Array.isArray(data.waiting) || !Array.isArray(data.attention)) throw new Error('Invalid runtime activity response')
  const keyOf = (row: unknown) => {
    if (!row || typeof row !== 'object') return null
    const entry = row as Record<string, unknown>
    return typeof entry.sessionId === 'string' && isAgentProvider(entry.provider)
      ? sessionIdentityKey({
          sessionId: entry.sessionId,
          provider: entry.provider,
          providerInstanceId: typeof entry.providerInstanceId === 'string' ? entry.providerInstanceId : undefined,
        })
      : null
  }
  for (const row of data.running) {
    const key = keyOf(row)
    if (!key) continue
    const pending =
      (Array.isArray(row.pendingPrompts) && row.pendingPrompts.length > 0) || (Array.isArray(row.pendingPermissions) && row.pendingPermissions.length > 0)
    result.set(key, pending ? 'needs-input' : 'running')
  }
  for (const [rows, state] of [
    [data.waiting, 'waiting'],
    [data.attention, 'needs-input'],
  ] as const) {
    for (const row of rows) {
      const key = keyOf(row)
      if (key && !result.has(key)) result.set(key, state)
    }
  }
  return result
}

/** Unanswered asks per session from the same registry read, so a row can say what is being asked. */
export function pluginPendingAsks(value: unknown): ReadonlyMap<string, readonly PendingPermission[]> {
  const result = new Map<string, readonly PendingPermission[]>()
  const running = (value as { running?: unknown } | null)?.running
  if (!Array.isArray(running)) return result
  for (const row of running as Record<string, unknown>[]) {
    if (!row || typeof row.sessionId !== 'string' || !isAgentProvider(row.provider)) continue
    const key = sessionIdentityKey({
      sessionId: row.sessionId,
      provider: row.provider,
      providerInstanceId: typeof row.providerInstanceId === 'string' ? row.providerInstanceId : undefined,
    })
    const payloads = [
      ...(Array.isArray(row.pendingPermissions) ? row.pendingPermissions : []),
      ...(Array.isArray(row.pendingPrompts) ? row.pendingPrompts : []),
    ]
    const asks = extractPendingPermissions(payloads, { sessionId: row.sessionId, provider: row.provider })
    if (asks.length) result.set(key, asks)
  }
  return result
}

function runtimeRef(row: unknown): PluginSessionRef | null {
  const entry = row as Record<string, unknown> | null
  return entry && typeof entry.sessionId === 'string' && isAgentProvider(entry.provider)
    ? {
        sessionId: entry.sessionId,
        provider: entry.provider,
        ...(typeof entry.providerInstanceId === 'string' ? { providerInstanceId: entry.providerInstanceId } : {}),
      }
    : null
}

/** Background work and scheduled wake-ups of each paused session, from the registry's waiting rows. */
export function pluginWaiting(rows: unknown): ReadonlyMap<string, PluginWaiting> {
  const result = new Map<string, PluginWaiting>()
  for (const row of Array.isArray(rows) ? rows : []) {
    const ref = runtimeRef(row)
    if (!ref) continue
    const { backgroundTasks, sessionCrons } = row as { backgroundTasks?: unknown; sessionCrons?: unknown }
    const tasks = (Array.isArray(backgroundTasks) ? (backgroundTasks as Record<string, unknown>[]) : []).flatMap((task) =>
      typeof task?.id === 'string' ? [{ id: task.id, description: typeof task.description === 'string' ? task.description : '' }] : [],
    )
    result.set(sessionIdentityKey(ref), { tasks, wakeups: Array.isArray(sessionCrons) ? sessionCrons.length : 0 })
  }
  return result
}

/** Every session the runtime read names, so one no listing holds can still be opened. */
export function pluginRuntimeRefs(value: unknown): ReadonlyMap<string, PluginSessionRef> {
  const data = (value ?? {}) as Record<string, unknown>
  const result = new Map<string, PluginSessionRef>()
  for (const rows of [data.running, data.waiting, data.attention]) {
    for (const row of Array.isArray(rows) ? rows : []) {
      const ref = runtimeRef(row)
      if (ref) result.set(sessionIdentityKey(ref), ref)
    }
  }
  return result
}
