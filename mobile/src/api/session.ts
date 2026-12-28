import { deliverComposerSteer, type ComposerSteerResult } from '../../../lib/composerSteering'
import { prepareComposerTurnRequest } from '../../../lib/composerSubmission'
import type { PendingPermission, PendingQuestionAnswers, PermissionResponse } from '../../../lib/permissions'
import type { Session } from '../../../lib/types'
import { ApiError, type Client } from './client'

export function sessionKey(session: Pick<Session, 'provider' | 'providerInstanceId' | 'sessionId'>): string {
  const provider = session.provider ?? 'claude'
  return `${provider}:${session.providerInstanceId ?? provider}:${session.sessionId}`
}

export function sessionPath(session: Session, route: string, query: Record<string, string | number> = {}): string {
  const params = new URLSearchParams()
  if (session.provider) params.set('provider', session.provider)
  if (session.providerInstanceId) params.set('providerInstanceId', session.providerInstanceId)
  for (const [name, value] of Object.entries(query)) params.set(name, String(value))
  return `/api/sessions/${encodeURIComponent(session.sessionId)}/${route}?${params.toString()}`
}

const target = (session: Session) => ({ provider: session.provider, providerInstanceId: session.providerInstanceId })

/** Labels a request so a retry is recognised; it guards nothing. */
export function requestId(): string {
  return `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/**
 * Starts a turn and watches it for a failure. The turn belongs to the computer: it carries on when
 * the phone leaves, so losing this stream is not an error, and only what the computer reports is.
 */
export async function sendTurn(client: Client, session: Session, message: string, hooks: {
  signal: AbortSignal
  onAccepted: () => void
  /** A new session gets its real id from the agent on its first turn. */
  onSession: (sessionId: string) => void
}): Promise<void> {
  const body = {
    ...prepareComposerTurnRequest(session, { message }, { turnRequestId: requestId() }),
    providerInstanceId: session.providerInstanceId,
  }
  let accepted = false
  let failure: string | undefined
  try {
    await client.stream(`/api/sessions/${encodeURIComponent(session.sessionId)}/messages`, { method: 'POST', body, signal: hooks.signal }, ({ event, data }) => {
      if (!accepted) { accepted = true; hooks.onAccepted() }
      const value = data as { error?: unknown; sessionId?: unknown } | null
      if (event === 'error') failure = typeof value?.error === 'string' ? value.error : 'The turn failed.'
      if (event === 'session' && typeof value?.sessionId === 'string') hooks.onSession(value.sessionId)
    })
  } catch (error) {
    if (!accepted) throw error
  }
  if (failure) throw new ApiError(failure, 500)
}

/** Adds a message to the turn already running. False when the agent did not take it. */
export async function steerTurn(client: Client, session: Session, message: string): Promise<boolean> {
  const result = await deliverComposerSteer(
    async payload => {
      const answer = await client.json<{ result?: ComposerSteerResult }>(`/api/sessions/${encodeURIComponent(session.sessionId)}/actions`, {
        // Without this an agent that cannot be steered has its turn ended instead.
        method: 'POST', body: { ...payload, ...target(session), allowInterrupt: false },
      })
      return answer.result ?? {}
    },
    { message, ...(session.provider ? { provider: session.provider } : {}) },
  )
  if ((result as { deliveryUncertain?: unknown }).deliveryUncertain === true) {
    throw new Error('The computer could not tell whether the agent got that. Check the conversation before sending it again.')
  }
  return result.delivered === true
}

export async function stopTurn(client: Client, session: Session): Promise<void> {
  await client.json(`/api/sessions/${encodeURIComponent(session.sessionId)}/interrupt`, { method: 'POST', body: target(session) })
}

export async function answerPermission(client: Client, session: Session, permission: PendingPermission, answer: PermissionResponse | PendingQuestionAnswers): Promise<void> {
  await client.json(`/api/sessions/${encodeURIComponent(permission.sessionId ?? session.sessionId)}/actions`, {
    method: 'POST',
    body: {
      ...target(session),
      permissionId: permission.id,
      ...(typeof answer === 'string' ? { action: 'respondPermission', response: answer } : { action: 'respondQuestion', answers: answer }),
    },
  })
}

export async function createSession(client: Client, from: Pick<Session, 'provider' | 'providerInstanceId' | 'cwd'>): Promise<Session> {
  const created = await client.json<Session>('/api/sessions/new', {
    method: 'POST', timeoutMs: 60_000,
    body: { provider: from.provider, providerInstanceId: from.providerInstanceId, cwd: from.cwd },
  })
  return {
    ...created,
    provider: created.provider ?? from.provider,
    providerInstanceId: created.providerInstanceId ?? from.providerInstanceId,
    cwd: created.cwd ?? from.cwd,
    isPending: created.isPending !== false,
  }
}
