// Which paired device a request came from, by its credential, never by what the
// client says about itself. Null for this machine. Node only.
import { evaluateRequestTrust, getRemoteAccessState } from '../remoteAuth'

export async function requestDevice(request: Request): Promise<string | null> {
  const verdict = await evaluateRequestTrust(request)
  if (verdict.source !== 'session' || !verdict.sessionId) return null
  const state = await getRemoteAccessState()
  return state.sessions.find((session) => session.id === verdict.sessionId)?.label ?? 'Paired device'
}
