import type { Session, SessionMessage } from './types'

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

// Codex includes the reset in local time in a failed turn, without a structured timestamp.
function stoppedLimit(id: string, text: string) {
  const retry = /try again at ([a-z]{3,9} \d{1,2})(?:st|nd|rd|th)?, (\d{4} \d{1,2}:\d{2} [ap]m)\b/i.exec(text)
  const reset = retry && Date.parse(retry[1] + ', ' + retry[2])
  return { id, reset: reset && Number.isFinite(reset) ? reset : undefined }
}

// Look only at the last reply. A mention in a prompt or earlier turn is history.
export function lastUsageLimit(messages: readonly SessionMessage[], session: Session, error?: string | null) {
  const reached = /^(?:Turn failed\s+)?(?:you['’]ve hit your (?:[\w-]+ )?limit\b|usage limit reached\b|you have reached your usage limit\b)/i
  if (error && reached.test(error.trim())) return stoppedLimit(error, error)
  for (let i = messages.length - 1; i >= 0; i--) {
    const row = messages[i]
    if (row.session_id !== session.sessionId || (row.provider && row.provider !== session.provider)) continue
    if (row.type === 'system') {
      const at = usageLimitResetsAt(row.message as Record<string, unknown>)
      if (at) return { id: row.uuid, reset: at * 1000 }
      continue
    }
    if (row.type !== 'assistant') break
    const content = row.message.content
    const text = typeof content === 'string' ? content : content?.find((block): block is import('./types').TextBlock => block.type === 'text')?.text
    if (text && reached.test(text.trim())) return stoppedLimit(row.uuid, text)
    break
  }
  return null
}
