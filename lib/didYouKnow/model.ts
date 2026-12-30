import { sessionIdentityKey, type SessionIdentity } from '../sessionIdentity'
import type { AgentProvider } from '../types'

export type FactsTarget = {
  provider: AgentProvider
  providerInstanceId: string
  sessionId: string
}

export function factsTarget(session: SessionIdentity): FactsTarget {
  const provider = session.provider ?? 'claude'
  return { provider, providerInstanceId: session.providerInstanceId || provider, sessionId: session.sessionId }
}

export const factsKey = sessionIdentityKey

export type FactSource = { messageId: string; quote: string }
export type ProjectFact = { title: string; fact: string; sources: FactSource[] }
export type FactsSnapshot = { facts: ProjectFact[]; updatedAt: number }
export type LoadFacts = (target: FactsTarget, force: boolean, signal: AbortSignal) => Promise<FactsSnapshot>

export const FACTS_REFRESH_MS = 15 * 60_000
export const FACTS_REFRESH_ERROR = 'Could not refresh project facts. Try again.'
export const FACTS_EMPTY = 'No supported project facts yet.'

const refreshErrors = {
  'claude-auth': 'Claude is signed out. Run claude auth login, then choose Refresh now.',
  timeout: 'Claude took too long to generate project facts. Try Refresh now.',
  transcript: 'Could not read this session’s transcript. Reopen the session and try again.',
  refresh: FACTS_REFRESH_ERROR,
} as const

type FactsErrorCode = keyof typeof refreshErrors

export class FactsRefreshError extends Error {
  constructor(readonly code: FactsErrorCode) {
    super(refreshErrors[code])
  }
}

export function factsErrorFromCode(code: unknown): FactsRefreshError {
  return new FactsRefreshError(typeof code === 'string' && Object.hasOwn(refreshErrors, code) ? (code as FactsErrorCode) : 'refresh')
}

export function factsStatus(snapshot: FactsSnapshot | null, pending: boolean): string | null {
  if (pending) return snapshot ? 'Refreshing project facts…' : 'Looking for project facts…'
  return snapshot ? `Updated ${new Date(snapshot.updatedAt).toLocaleString()}` : null
}
