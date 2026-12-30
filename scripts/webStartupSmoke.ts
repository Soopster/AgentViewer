import assert from 'node:assert/strict'
import { createWebStartupReader, WEB_STARTUP_PATHS } from '../lib/web/startup'

const fetchBefore = globalThis.fetch
const calls: string[] = []
let respondToStartup: (response: Response) => void = () => {}
try {
  globalThis.fetch = async (input) => {
    const path = String(input)
    calls.push(path)
    if (path === '/api/web/startup')
      return new Promise((resolve) => {
        respondToStartup = resolve
      })
    if (path === '/api/web/batch') return Response.json(null, { status: 404 })
    return Response.json({ source: path })
  }
  const startup = createWebStartupReader()
  const pending = WEB_STARTUP_PATHS.map((path) => startup.read(path))
  assert.deepEqual(calls, ['/api/web/startup'])
  startup.invalidate('/api/views')
  const sections = Object.fromEntries(
    WEB_STARTUP_PATHS.flatMap((path) => (path === '/api/spaces' ? [] : [[path, { ok: true, status: 200, body: { source: 'startup' } }]])),
  )
  respondToStartup(Response.json(sections))
  const results = await Promise.all(pending)
  assert.deepEqual(
    results.map((result) => (result.body as { source: string }).source),
    ['startup', 'startup', 'startup', '/api/views', '/api/spaces'],
  )
  assert.deepEqual(calls, ['/api/web/startup', '/api/web/batch', '/api/views', '/api/spaces'])
  assert.deepEqual((await startup.read('/api/views')).body, { source: '/api/views' })
} finally {
  globalThis.fetch = fetchBefore
}
console.log('Web startup: one shared request, per-section fallback, and mutation invalidation passed')
