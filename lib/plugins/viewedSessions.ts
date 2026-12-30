/** Sessions a surface shows beside the selected one. An in-app alert about one of them tells the reader nothing new. */
import type { AgentProvider } from '../types'

const viewed = new Map<object, ReadonlySet<string>>()
const keyOf = (session: { provider: AgentProvider; sessionId: string }) => `${session.provider}:${session.sessionId}`

/** Replaces what `owner` shows; an empty list is a surface that closed. */
export function setViewedSessions(owner: object, sessions: readonly { provider: AgentProvider; sessionId: string }[]): void {
  if (sessions.length) viewed.set(owner, new Set(sessions.map(keyOf)))
  else viewed.delete(owner)
}
export const isSessionViewed = (session: { provider: AgentProvider; sessionId: string }): boolean => [...viewed.values()].some((set) => set.has(keyOf(session)))
