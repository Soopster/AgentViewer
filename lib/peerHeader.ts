// The reading half of lib/peerGuard.ts, free of node:http.

export const PEER_HEADER = 'x-agent-viewer-peer'
export const PEER_TOKEN_KEY = Symbol.for('agentViewer.peerToken')

/** True only when the server itself saw the request come from this machine. */
export function isLocalPeer(headers: { get(name: string): string | null }): boolean {
  const token = (globalThis as unknown as Record<symbol, unknown>)[PEER_TOKEN_KEY]
  return typeof token === 'string' && headers.get(PEER_HEADER) === `${token} local`
}

/** Only the socket guard can stamp a verified TLS connection. */
export function isSecurePeer(headers: { get(name: string): string | null }): boolean {
  const token = (globalThis as unknown as Record<symbol, unknown>)[PEER_TOKEN_KEY]
  return typeof token === 'string' && headers.get(PEER_HEADER) === `${token} https`
}
