// Apart from the pool so the Coordinator can set a rule without loading the ACP SDK.
import type { RequestPermissionRequest } from '@agentclientprotocol/sdk/unstable'

/**
 * A rule that answers a session's permission request without a person. The pool
 * knows nothing about what makes a request safe; whoever owns the session says.
 * Returning false queues the request for the UI as usual.
 */
export type AcpPermissionRule = (request: RequestPermissionRequest) => boolean
const permissionRules = new Map<string, AcpPermissionRule>()

/** Sets or, with null, removes the session's permission rule. */
export function setAcpPermissionRule(sessionId: string, rule: AcpPermissionRule | null): void {
  if (rule) permissionRules.set(sessionId, rule)
  else permissionRules.delete(sessionId)
}

export function readAcpPermissionRule(sessionId: string): AcpPermissionRule | undefined {
  return permissionRules.get(sessionId)
}
