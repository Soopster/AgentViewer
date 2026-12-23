// Records, on every incoming request, whether the socket peer is this machine.
// Origin, Host and X-Forwarded-For are all chosen by the client, so locality can
// only come from the socket, and only the HTTP server sees that. Installed by
// instrumentation.ts, so every way of starting the web server has it; without it
// no request counts as local.

import http from 'node:http'
import https from 'node:https'
import { randomBytes } from 'node:crypto'
import { PEER_HEADER, PEER_TOKEN_KEY } from './peerHeader'

const INSTALLED = Symbol.for('agentViewer.peerGuardInstalled')

const address = (value: string) => value.trim().replace(/^::ffff:/i, '')
const isLoopback = (value: string) => value === '::1' || value.startsWith('127.')

export function isSameMachinePeer(request: http.IncomingMessage): boolean {
  const { remoteAddress, localAddress } = request.socket
  if (!remoteAddress) return false
  const peer = address(remoteAddress)
  // Connecting to this machine's own LAN address is still this machine.
  if (!isLoopback(peer) && peer !== address(localAddress ?? '')) return false
  // A local forwarder (tailscale serve, a reverse proxy) names the real client.
  const forwarded = request.headers['x-forwarded-for']
  return [forwarded ?? []].flat().join(',').split(',')
    .map(address).every((hop) => !hop || isLoopback(hop))
}

function stamp(request: http.IncomingMessage, token: string): void {
  const value = `${token} ${isSameMachinePeer(request) ? 'local' : 'remote'}`
  // Whatever the client sent under this name is replaced.
  for (let index = request.rawHeaders.length - 2; index >= 0; index -= 2) {
    if (request.rawHeaders[index]!.toLowerCase() === PEER_HEADER) request.rawHeaders.splice(index, 2)
  }
  request.rawHeaders.push(PEER_HEADER, value)
  request.headers[PEER_HEADER] = value
}

export function installPeerGuard(): void {
  const shared = globalThis as unknown as Record<symbol, unknown>
  const token = (shared[PEER_TOKEN_KEY] as string | undefined) ?? randomBytes(18).toString('hex')
  shared[PEER_TOKEN_KEY] = token
  for (const { prototype } of [http.Server, https.Server]) {
    const target = prototype as unknown as { emit: (event: string, ...args: unknown[]) => boolean; [INSTALLED]?: boolean }
    if (Object.hasOwn(target, INSTALLED)) continue
    const emit = target.emit
    target.emit = function (this: unknown, event: string, ...args: unknown[]) {
      if (event === 'request' || event === 'upgrade') stamp(args[0] as http.IncomingMessage, token)
      return emit.call(this, event, ...args)
    }
    target[INSTALLED] = true
  }
}

/** For smokes that call route handlers directly, with no server to stamp them. */
export function localPeerHeaders(): Record<string, string> {
  installPeerGuard()
  return { [PEER_HEADER]: `${(globalThis as unknown as Record<symbol, string>)[PEER_TOKEN_KEY]} local` }
}
