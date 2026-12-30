import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { machineHeaders, parsePairingUrl } from '../lib/machines.mjs'
import { remotePairingUrl } from '../lib/plugins/remoteAccess'
import config from '../next.config'

const cwd = process.cwd()
const originalOrigin = process.env.BRUMBY_REMOTE_ORIGIN
const root = await mkdtemp(join(tmpdir(), 'brumby-security-'))
process.chdir(root)
try {
  const { localPeerHeaders } = await import('../lib/peerGuard')
  const { mintPairing, revokeRemoteSession } = await import('../lib/remoteAuth')
  const { listAdvertisedEndpoints } = await import('../lib/remoteEndpoints')
  const { POST } = await import('../app/api/remote/handshake/route')
  const { proxy } = await import('../proxy')
  const tls = localPeerHeaders('https')
  const pairing = await mintPairing({ scope: 'read-only' })
  const redeem = (headers: Record<string, string>) =>
    POST(
      new NextRequest('https://av.test/api/remote/handshake', {
        method: 'POST',
        headers: { ...headers, authorization: `Bearer ${pairing.token}` },
      }),
    )
  assert.equal((await redeem({ 'x-forwarded-proto': 'https' })).status, 403)
  const response = await redeem(tls)
  assert.equal(response.status, 200)
  assert.equal((await redeem(tls)).status, 401)
  const setCookie = response.headers.get('set-cookie')!
  for (const flag of ['Secure', 'HttpOnly', 'SameSite=lax']) assert.match(setCookie, new RegExp(flag, 'i'))
  const cookie = setCookie.split(';')[0]!
  const request = (path: string, headers = tls) => proxy(new NextRequest('https://av.test' + path, { headers: { cookie, ...headers } }))
  assert.equal((await request('/api/sessions', {})).status, 403)
  assert.equal((await request('/api/sessions')).status, 200)
  assert.equal((await request('/api/remote-access')).status, 403)
  assert.equal(await revokeRemoteSession((await response.json()).device.id), true)
  assert.equal((await request('/api/sessions')).status, 403)

  const insecure = 'http://av.test'
  assert.throws(() => parsePairingUrl(insecure + '/pair#token=test'), /HTTPS/)
  assert.throws(() => machineHeaders({ baseUrl: insecure, credential: 'test' }), /HTTPS/)
  assert.equal(parsePairingUrl('http://127.0.0.1:3000/pair#token=test').token, 'test')
  const lan = { id: 'lan', kind: 'lan' as const, source: 'test', https: false, host: '192.168.1.20', label: 'LAN' }
  delete process.env.BRUMBY_REMOTE_ORIGIN
  assert.deepEqual((await listAdvertisedEndpoints([lan])).endpoints, [])
  const view = { enabled: true, pairing, sessions: [], endpoints: [lan], defaultId: lan.id, port: 3000 }
  assert.equal(remotePairingUrl(view), null)
  process.env.BRUMBY_REMOTE_ORIGIN = 'https://av.test:8443'
  assert.ok(remotePairingUrl({ ...view, ...(await listAdvertisedEndpoints([lan])) })?.startsWith('https://av.test:8443/pair#'))
  process.env.BRUMBY_REMOTE_ORIGIN = insecure
  await assert.rejects(listAdvertisedEndpoints(), /HTTPS/)

  const policy = async () => (await request('/pair')).headers.get('Content-Security-Policy')!
  const first = await policy()
  assert.match(first, /script-src 'self' 'nonce-/)
  assert.ok(!first.includes("'unsafe-eval'"))
  assert.match(first, /frame-ancestors 'self'/)
  assert.notEqual(first, await policy())
  const headers = (await config.headers!())[0]!.headers
  for (const key of ['X-Content-Type-Options', 'Referrer-Policy', 'X-Frame-Options', 'Permissions-Policy']) {
    assert.ok(headers.some((header) => header.key === key))
  }
  console.log('Security checks passed: HTTPS, one-time pairing, device scope, revocation, CSP and headers')
} finally {
  if (originalOrigin === undefined) delete process.env.BRUMBY_REMOTE_ORIGIN
  else process.env.BRUMBY_REMOTE_ORIGIN = originalOrigin
  process.chdir(cwd)
  await rm(root, { recursive: true, force: true })
}
