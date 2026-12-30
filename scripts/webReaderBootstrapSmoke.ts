// Small reads asked for together travel as one request (lib/web/batch.ts), answered by the
// routes they name (app/api/web/batch). Drives the client half against the real route.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { requiredScopeFor } from '../lib/routeScopes'
import { matchWebBatchRoute, WEB_BATCH_ROUTES, type WebBatchLine } from '../lib/web/batchRoutes'
import { fetchJson, readJson } from '../lib/web/batch'
import { sharedJson } from '../lib/web/poll'
import { readWebReaderSection } from '../lib/web/readerBootstrap'

const fetchBefore = globalThis.fetch
const cwdBefore = process.cwd()
const scratch = mkdtempSync(join(tmpdir(), 'web-batch-'))
let calls: string[] = []
type Answer = (paths: string[]) => Response | Promise<Response>
let batch: Answer = () => Response.json(null, { status: 404 })
const line = (index: number, body: unknown, status = 200) => `${JSON.stringify({ index, ok: status < 400, status, body } satisfies WebBatchLine)}\n`

try {
  for (const route of WEB_BATCH_ROUTES) {
    assert.equal(requiredScopeFor('GET', route.replace('[sessionId]', 'abc')), 'read', `${route} may be batched only while it is a read`)
  }
  assert.equal(matchWebBatchRoute('/api/sessions/running'), null)
  assert.equal(matchWebBatchRoute('/api/remote-access'), null)
  assert.equal(matchWebBatchRoute('/api/sessions/a/messages?limit=1'), null, 'a transcript is never held in a batch')
  assert.deepEqual(matchWebBatchRoute('/api/sessions/a%2Fb/goal?provider=pi'), { route: '/api/sessions/[sessionId]/goal', sessionId: 'a/b' })

  globalThis.fetch = async (input, init) => {
    const path = String(input)
    calls.push(path)
    init?.signal?.throwIfAborted()
    return path === '/api/web/batch' ? batch((JSON.parse(String(init!.body)) as { paths: string[] }).paths) : Response.json({ alone: path })
  }

  // One request for everything asked at once, and a slow read holds up no other.
  let release = () => {}
  batch = (paths) =>
    new Response(
      new ReadableStream({
        async start(controller) {
          const bytes = new TextEncoder().encode(line(1, { path: paths[1], text: 'é' }))
          controller.enqueue(bytes.slice(0, bytes.length - 6)) // a line and a character may arrive in two pieces
          controller.enqueue(bytes.slice(bytes.length - 6))
          controller.enqueue(new TextEncoder().encode(line(2, { error: 'broken' }, 500)))
          await new Promise<void>((resolve) => {
            release = resolve
          })
          controller.enqueue(new TextEncoder().encode(line(0, { path: paths[0] })))
          controller.close()
        },
      }),
    )
  const session = { sessionId: 'saved/session', provider: 'codex' as const, providerInstanceId: 'work' }
  let slowDone = false
  const slow = readWebReaderSection(session, 'commands').then((result) => {
    slowDone = true
    return result
  })
  const info = readWebReaderSection(session, 'info')
  const failed = readJson('/api/focus', 'Focus failed').catch((error) => (error as Error).message)
  const infoAgain = readWebReaderSection(session, 'info')
  assert.deepEqual((await info).body, { path: '/api/sessions/saved%2Fsession?provider=codex&providerInstanceId=work', text: 'é' })
  assert.equal(await failed, 'broken', "a failure keeps the route's own message")
  assert.equal(await infoAgain, await info)
  assert.equal(slowDone, false)
  release()
  assert.deepEqual((await slow).body, { path: '/api/sessions/saved%2Fsession/commands?provider=codex&providerInstanceId=work' })
  assert.deepEqual(calls, ['/api/web/batch'])

  // One read alone is an ordinary GET; an aborted one is never sent.
  calls = []
  const aborted = new AbortController()
  const dropped = fetchJson('/api/views', aborted.signal).catch((error) => (error as Error).name)
  const alone = fetchJson('/api/focus')
  aborted.abort()
  assert.equal(await dropped, 'AbortError')
  assert.deepEqual((await alone).body, { alone: '/api/focus' })
  assert.deepEqual(calls, ['/api/focus'])

  // Whatever a batch does not answer is asked for on its own: a refusal, or a connection cut half way.
  calls = []
  batch = () => Response.json(null, { status: 404 })
  assert.deepEqual(
    (await Promise.all([fetchJson('/api/focus'), fetchJson('/api/views')])).map((read) => read.body),
    [{ alone: '/api/focus' }, { alone: '/api/views' }],
  )
  let sent = 0
  batch = () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          if (sent++) controller.error(new Error('cut'))
          else controller.enqueue(new TextEncoder().encode(line(0, 'kept')))
        },
      }),
    )
  calls = []
  assert.deepEqual(
    (await Promise.all([fetchJson('/api/focus'), fetchJson('/api/views')])).map((read) => read.body),
    ['kept', { alone: '/api/views' }],
  )
  assert.deepEqual(calls, ['/api/web/batch', '/api/views'])

  // The real route: the same answers as asking each route itself, and nothing outside the list.
  process.chdir(scratch)
  const { NextRequest } = await import('next/server')
  const { POST } = await import('../app/api/web/batch/route')
  const post = (paths: unknown) => POST(new NextRequest('http://localhost/api/web/batch', { method: 'POST', body: JSON.stringify({ paths }) }))
  const bookmarks = '/api/sessions/a%2Fb/bookmarks?provider=claude'
  const answer = await post(['/api/remote-access', bookmarks, '/api/views', 'http://example.com/api/views', '/api/sessions/a/raw', 7])
  assert.match(answer.headers.get('content-type') ?? '', /^application\/json/, 'the type Next compresses')
  const lines = new Map(
    (await answer.text())
      .trim()
      .split('\n')
      .map((text) => {
        const value = JSON.parse(text) as WebBatchLine
        return [value.index, value]
      }),
  )
  assert.deepEqual(
    [0, 3, 4, 5].map((index) => lines.get(index)?.status),
    [404, 404, 404, 404],
  )
  assert.equal((lines.get(1)!.body as { sessionId: string }).sessionId, 'a/b')
  const { GET } = await import('../app/api/views/route')
  assert.deepEqual(lines.get(2)!.body, await (await GET()).json())
  assert.equal((await post(Array(33).fill('/api/views'))).status, 400)

  // Shared reads still answer from memory for as long as they are asked to.
  calls = []
  await sharedJson('/api/focus', 1000)
  await sharedJson('/api/focus', 1000)
  assert.equal(calls.length, 1)
} finally {
  globalThis.fetch = fetchBefore
  process.chdir(cwdBefore)
  rmSync(scratch, { recursive: true, force: true })
}
console.log('Web batch: one request, answers as they arrive, individual fallback, and only listed reads passed')
