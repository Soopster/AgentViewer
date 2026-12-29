import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { evaluateRequestTrust, isLocalOrigin } from '@/lib/remoteAuth'
import { requiredScopeFor } from '@/lib/routeScopes'
import { isLocalPeer, isSecurePeer, PEER_HEADER } from '@/lib/peerHeader'
import { installPeerGuard } from '@/lib/peerGuard'

// Also done at startup by instrumentation.ts. Repeated here because a dev server
// that reloads this file has not run that again; installing twice is a no-op.
installPeerGuard()

// Reject mutation requests from non-local callers unless they're trusted —
// this prevents drive-by CSRF: a malicious page open in the same browser
// cannot fork sessions, send prompts, or overwrite provider config.
const MUTATION_METHODS = new Set(['POST', 'PATCH', 'DELETE', 'PUT'])

function corsHeaders(origin: string): HeadersInit {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  }
}

function pageResponse(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' blob: 'wasm-unsafe-eval'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    "media-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "connect-src 'self' ws: wss: https: http://localhost:* http://127.0.0.1:*",
    "frame-src 'self' https: http: blob:",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ')
  const headers = new Headers(request.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const response = NextResponse.next({ request: { headers } })
  response.headers.set('Content-Security-Policy', policy)
  return response
}

export async function proxy(request: NextRequest) {
  // A page asked for in the server's first moments, before the guard was installed: sent again, it is marked.
  if (request.method === 'GET' && !request.headers.has(PEER_HEADER) && !request.nextUrl.pathname.startsWith('/api')) {
    return NextResponse.redirect(request.nextUrl, 307)
  }
  if (!isLocalPeer(request.headers) && !isSecurePeer(request.headers)) {
    return NextResponse.json({ error: 'Remote access requires HTTPS' }, { status: 403 })
  }

  if (!request.nextUrl.pathname.startsWith('/api/') && request.nextUrl.pathname !== '/api') {
    return pageResponse(request)
  }

  // A2A is an explicitly enabled, bearer-authenticated external facade. It
  // must accept non-local origins; handleA2AHttpRequest owns its auth gate.
  if (request.nextUrl.pathname === '/api/a2a' || request.nextUrl.pathname.startsWith('/api/a2a/')) {
    return NextResponse.next()
  }

  const origin = request.headers.get('origin')
  const isRemoteOrigin = origin != null && !isLocalOrigin(origin)

  // Answer CORS preflight directly — none of the existing route handlers
  // export OPTIONS, and this only needs headers, no route logic. Must run
  // before the handshake exemption below, or preflight for it 405s instead
  // of getting a proper 204.
  if (request.method === 'OPTIONS') {
    return isRemoteOrigin ? new NextResponse(null, { status: 204, headers: corsHeaders(origin) }) : NextResponse.next()
  }

  // The handshake route is the one place a bearer token arrives with no
  // cookie yet — it must see every attempt (including invalid ones) itself
  // to return its own 401 + WWW-Authenticate, not this file's generic 403.
  if (request.nextUrl.pathname === '/api/remote/handshake') {
    const response = NextResponse.next()
    if (isRemoteOrigin) {
      for (const [key, value] of Object.entries(corsHeaders(origin))) {
        response.headers.set(key, value)
      }
    }
    return response
  }

  // A request from another machine, or from a non-local page, needs a credential
  // for every method: an unauthenticated GET would leak full session transcripts
  // to anyone who can reach a LAN bind. Same-machine traffic only has its
  // mutations checked. The socket decides which machine (lib/peerGuard.ts);
  // a client can omit or forge Origin.
  const needsCheck = isRemoteOrigin || !isLocalPeer(request.headers) || MUTATION_METHODS.has(request.method)
  if (needsCheck) {
    const verdict = await evaluateRequestTrust(request)
    if (!verdict.trusted) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    // A read-only pairing may watch anything it can already see, but must not
    // drive a session. What counts as driving is declared per route+method in
    // lib/routeScopes.ts — the HTTP method alone gets this wrong in both
    // directions (a POST that only reads, a GET that leaks the pairing token).
    if (verdict.scope === 'read-only'
      && requiredScopeFor(request.method, request.nextUrl.pathname) === 'write') {
      return NextResponse.json(
        { error: 'This device is paired read-only' },
        { status: 403, headers: isRemoteOrigin && origin ? corsHeaders(origin) : undefined },
      )
    }
  }

  const response = NextResponse.next()
  if (isRemoteOrigin) {
    for (const [key, value] of Object.entries(corsHeaders(origin))) {
      response.headers.set(key, value)
    }
  }
  return response
}

export const config = {
  matcher: ['/api/:path*', '/', '/agents', '/analytics', '/pair', '/terminal'],
}
