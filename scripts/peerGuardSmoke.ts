// Locality comes from the socket, never from anything the client sends.
import assert from 'node:assert/strict'
import http, { createServer, type IncomingMessage } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const root = await mkdtemp(path.join(tmpdir(), 'peer-guard-'))
process.chdir(root)
const { installPeerGuard, isSameMachinePeer, localPeerHeaders } = await import('../lib/peerGuard')
const { NextRequest } = await import('next/server')
const { proxy } = await import('../proxy')

const fake = (remoteAddress: string | undefined, localAddress = '192.168.1.5', headers = {}) =>
  isSameMachinePeer({ socket: { remoteAddress, localAddress }, headers } as unknown as IncomingMessage)
assert.equal(fake('127.0.0.1'), true)
assert.equal(fake('::1'), true)
assert.equal(fake('::ffff:127.0.0.1'), true)
assert.equal(fake('::ffff:192.168.1.5'), true, 'this machine by its own LAN address')
assert.equal(fake('192.168.1.20'), false)
assert.equal(fake(undefined), false)
assert.equal(fake('192.168.1.20', '192.168.1.5', { 'x-forwarded-for': '127.0.0.1' }), false)
assert.equal(fake('127.0.0.1', '127.0.0.1', { 'x-forwarded-for': '100.64.0.9' }), false, 'tailscale serve')
assert.equal(fake('127.0.0.1', '127.0.0.1', { 'x-forwarded-for': '127.0.0.1, ::1' }), true)
for (const host of ['localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.5:3000']) {
  assert.equal(fake('127.0.0.1', '127.0.0.1', { host }), true, host)
}
assert.equal(fake('127.0.0.1', '127.0.0.1', { host: 'evil.example:3000' }), false, 'DNS rebinding')
assert.equal(fake('127.0.0.1', '127.0.0.1', { forwarded: 'for=192.168.1.20' }), false)

// No guard installed: a request claiming to be local is not believed.
const claim = new NextRequest('http://localhost/api/sessions', { headers: { 'x-brumby-peer': 'undefined local' } })
assert.equal((await proxy(claim)).status, 403)
// A page asked for before the guard was there is asked for again; anything else is refused.
const early = await proxy(new NextRequest('http://localhost/analytics?a=1'))
assert.deepEqual([early.status, early.headers.get('location')], [307, 'http://localhost/analytics?a=1'])
assert.equal((await proxy(new NextRequest('http://localhost/api/sessions'))).status, 403)
assert.equal((await proxy(new NextRequest('http://localhost/', { headers: { 'x-brumby-peer': 'undefined local' } }))).status, 403)

installPeerGuard()
installPeerGuard()
const server = createServer(async (request, response) => {
  const headers = new Headers()
  for (const [name, value] of Object.entries(request.headers)) headers.set(name, String(value))
  const verdict = await proxy(new NextRequest(`http://localhost${request.url}`, { method: request.method, headers }))
  response.writeHead(verdict.status, { 'x-accepts': String(request.headers['accept-encoding']) }).end()
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const { port } = server.address() as { port: number }
const accepts = (headers: Record<string, string>) =>
  new Promise<unknown>((resolve, reject) => {
    http
      .request({ port, path: '/', headers: { 'accept-encoding': 'gzip', ...headers } }, (response) => {
        response.resume()
        resolve(response.headers['x-accepts'])
      })
      .on('error', reject)
      .end()
  })
const status = (method: string, headers: Record<string, string> = {}) =>
  new Promise<number>((resolve, reject) => {
    http
      .request({ port, method, path: '/api/remote-access', headers }, (response) => {
        response.resume()
        resolve(response.statusCode!)
      })
      .on('error', reject)
      .end()
  })

try {
  assert.equal(await status('GET'), 200)
  assert.equal(await status('POST'), 200)
  // A forwarded caller omitting Origin used to read and drive everything.
  const away = { 'x-forwarded-for': '192.168.1.20' }
  assert.equal(await status('GET', away), 403)
  assert.equal(await status('GET', { 'x-forwarded-proto': 'https' }), 403, 'a local TLS proxy must authenticate')
  assert.equal(await status('GET', { ...away, 'x-forwarded-proto': 'https' }), 403, 'TLS alone grants no scope')
  assert.equal(await status('POST', away), 403)
  assert.equal(await status('GET', { ...away, origin: 'http://localhost:3000' }), 403, 'forged Origin')
  assert.equal(await status('GET', { ...away, ...localPeerHeaders() }), 403, 'forged peer header')
  assert.equal(await status('GET', { host: 'evil.example' }), 403, 'rebound name')
  assert.equal(await status('GET', { origin: 'http://evil.example' }), 403, 'a foreign page on this machine')
  assert.equal(await accepts({}), 'undefined', 'a browser on this machine is sent plain bytes')
  assert.equal(await accepts(away), 'gzip', 'a caller elsewhere still gets compression')
  console.log('peer guard smoke: ok')
} finally {
  server.close()
  await rm(root, { recursive: true, force: true })
}
