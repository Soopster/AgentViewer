// What a running turn is waiting on. A usage-limit wait carries its reset time (unix seconds) in the value,
// so it stays a primitive that state can compare.
export type LiveTurnStatus = 'requesting' | 'compacting' | 'retrying' | `usage-limit:${number}` | null

/** A retry that waits hours for the account's limit is not a "transient error", so it gets its own status. */
export function apiRetryStatus(frame: Record<string, unknown>): LiveTurnStatus {
  const resetsAt = usageLimitResetsAt(frame)
  return resetsAt === null ? 'retrying' : `usage-limit:${resetsAt}`
}

export function usageLimitResetsAt(payload: Record<string, unknown>): number | null {
  const limit = payload.usage_limit && typeof payload.usage_limit === 'object' ? payload.usage_limit as { resets_at?: unknown } : null
  return typeof limit?.resets_at === 'number' && Number.isFinite(limit.resets_at) ? limit.resets_at : null
}

export function usageLimitWaitText(resetsAt: number, now = Date.now()): string {
  const at = new Date(resetsAt * 1000)
  const sameDay = at.toDateString() === new Date(now).toDateString()
  const when = at.toLocaleString(undefined, sameDay
    ? { hour: 'numeric', minute: '2-digit' }
    : { weekday: 'short', hour: 'numeric', minute: '2-digit' })
  return `Usage limit reached; Claude continues when it resets at ${when}`
}

export function liveTurnStatusText(status: LiveTurnStatus): string | null {
  if (status === 'retrying') return 'Retrying after a transient error…'
  if (status === 'compacting') return 'Compacting conversation to free up context…'
  if (status?.startsWith('usage-limit:')) return usageLimitWaitText(Number(status.slice('usage-limit:'.length)))
  return null
}
