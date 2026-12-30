// Records, on every incoming request, whether the socket peer is this machine.
// Origin, Host and X-Forwarded-For are all chosen by the client, so locality can
// only come from the socket, and only the HTTP server sees that. Installed by
// instrumentation.ts, so every way of starting the web server has it; without it
// no request counts as local.

import http from 'node:http'
import https from 'node:https'
import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { PEER_HEADER, PEER_TOKEN_KEY } from './peerHeader'

const INSTALLED = Symbol.for('brumby.peerGuardInstalled')

// Every way node:http hands a request to the application.
const STAMPED_EVENTS = new Set(['request', 'upgrade', 'connect', 'checkContinue', 'checkExpectation'])

const address = (value: string) => value.trim().replace(/^::ffff:/i, '')
const isLoopback = (value: string) => value === '::1' || value.startsWith('127.')

// A page on another domain can point its name at 127.0.0.1 (DNS rebinding) and
// then send same-origin reads with no Origin at all. That needs a DNS name in
// Host, so only an IP address or localhost can be this machine's own traffic.
function isUnreboundHost(host: string | undefined): boolean {
  if (!host) return true // not a browser
  const name = host
    .replace(/:\d*$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
  return name === 'localhost' || name.endsWith('.localhost') || isIP(name) !== 0
}

// Only a forwarder adds these; we read the client list from X-Forwarded-For alone.
const FORWARDER_HEADERS = ['forwarded', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip']

export function isSameMachinePeer(request: http.IncomingMessage): boolean {
  const { remoteAddress, localAddress } = request.socket
  if (!remoteAddress) return false
  const peer = address(remoteAddress)
  // Connecting to this machine's own LAN address is still this machine.
  if (!isLoopback(peer) && peer !== address(localAddress ?? '')) return false
  if (!isUnreboundHost(request.headers.host)) return false
  if (FORWARDER_HEADERS.some((name) => request.headers[name] !== undefined)) return false
  // A local forwarder (tailscale serve, a reverse proxy) names the real client.
  const forwarded = request.headers['x-forwarded-for']
  return [forwarded ?? []]
    .flat()
    .join(',')
    .split(',')
    .map(address)
    .every((hop) => !hop || isLoopback(hop))
}

function dropHeader(request: http.IncomingMessage, name: string): void {
  for (let index = request.rawHeaders.length - 2; index >= 0; index -= 2) {
    if (request.rawHeaders[index]!.toLowerCase() === name) request.rawHeaders.splice(index, 2)
  }
  delete request.headers[name]
}

function stamp(request: http.IncomingMessage, token: string): void {
  const peer = address(request.socket.remoteAddress ?? '')
  // Only the local TLS terminator may attest to the outer connection.
  // Classify before Next fills in forwarded headers. A proxy is never local.
  const forwarded = request.headers['x-forwarded-proto']
  const secure = ('encrypted' in request.socket && request.socket.encrypted === true) || (isLoopback(peer) && forwarded === 'https')
  const local = forwarded === undefined && isSameMachinePeer(request)
  const value = `${token} ${local ? 'local' : secure ? 'https' : 'remote'}`
  // Whatever the client sent under this name is replaced.
  dropHeader(request, PEER_HEADER)
  // Compressing for a browser on this machine saves nothing and costs CPU on every response.
  // A phone, or anything behind a forwarder, still gets it.
  if (local) dropHeader(request, 'accept-encoding')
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
      if (STAMPED_EVENTS.has(event)) stamp(args[0] as http.IncomingMessage, token)
      return emit.call(this, event, ...args)
    }
    target[INSTALLED] = true
  }
}

/** For smokes that call route handlers directly, with no server to stamp them. */
export function localPeerHeaders(kind: 'local' | 'https' = 'local'): Record<string, string> {
  installPeerGuard()
  return { [PEER_HEADER]: `${(globalThis as unknown as Record<symbol, string>)[PEER_TOKEN_KEY]} ${kind}` }
}
