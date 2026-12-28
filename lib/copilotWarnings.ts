import { postViewerAttention } from './viewerAttention'

declare global {
  // eslint-disable-next-line no-var
  var __agentViewerCopilotWarnings: Set<string> | undefined
}

/**
 * Copilot says some things only as a `session.warning`: a prompt its policy blocked, a plan running out.
 * Without a note the turn just ends. Each text is said once per session and process, since some repeat every turn.
 */
export function reportCopilotWarning(sessionId: string, event: { type: string; data?: unknown }): boolean {
  if (event.type !== 'session.warning') return false
  const { message, url, originatingMessageId } = (event.data ?? {}) as Record<string, unknown>
  if (typeof message !== 'string' || !message.trim()) return false
  const said = (globalThis.__agentViewerCopilotWarnings ??= new Set())
  // A warning about one prompt is news each time a prompt is refused.
  const key = JSON.stringify([sessionId, message, originatingMessageId ?? null])
  if (said.has(key)) return false
  if (said.size >= 500) said.clear()
  said.add(key)
  postViewerAttention({ sessionId, provider: 'copilot', title: 'Copilot warning', detail: typeof url === 'string' && url ? `${message}\n${url}` : message })
  return true
}
