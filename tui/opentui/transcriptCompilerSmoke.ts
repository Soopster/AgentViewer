// Real worker + disposable compiler against a local synthetic daemon.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { buildInputPerfMessages } from './inputPerfFixture'
import { readAndBuildTranscriptAsync, readTranscriptRange } from './threadingWorkerClient'
import { compileColdDisplay } from './transcriptCompilerClient'
import { TranscriptPages, type PageQuery } from './transcriptPages'
import { buildDisplayRows } from './transcriptDisplay'

const raw = buildInputPerfMessages('realistic', Number(process.env.TUI_MEMORY_MESSAGES ?? 1500), 'daemon')
const body = JSON.stringify({ messages: raw })
let reads = 0
let continuations = 0
const server = createServer((req, res) => {
  const url = new URL(req.url!, 'http://localhost')
  res.setHeader('Content-Type', 'application/json')
  if (url.pathname.endsWith('/messages')) {
    // Keep the performance fixture's pre-serialized response. Exercise
    // bounded windows and cursor validation in the correctness run.
    if (process.env.TUI_MEMORY_SESSIONS) {
      reads++
      res.end(body)
      return
    }
    const limit = Math.min(2000, Number(url.searchParams.get('limit')))
    const offset = url.searchParams.has('tail') ? Math.max(0, raw.length - limit) : Number(url.searchParams.get('offset'))
    if (offset) {
      continuations++
      assert.equal(url.searchParams.get('expectUuid'), raw[offset]?.uuid)
    } else reads++
    res.end(JSON.stringify({ offset, total: raw.length, messages: raw.slice(offset, offset + limit) }))
  } else res.end('{"info":null}')
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert.ok(address && typeof address === 'object')
process.env.BRUMBY_ATTACH = 'http://127.0.0.1:' + address.port
if (!process.env.TUI_MEMORY_SESSIONS) process.env.BRUMBY_TUI_INGEST = '1'
const query: PageQuery = {
  session: { provider: 'claude', sessionId: 'daemon' },
  revision: 1,
  generation: 0,
  density: 'balanced',
  showToolCalls: true,
  count: 80,
  scrollback: { showThinking: true, showSubagents: true },
}
try {
  if (process.env.TUI_MEMORY_SESSIONS) {
    const held = []
    for (let i = 0; i < Number(process.env.TUI_MEMORY_SESSIONS); i++) {
      held.push(await readTranscriptRange({ ...query, session: { ...query.session, sessionId: 'daemon-' + i } }))
    }
    await new Promise((resolve) => setTimeout(resolve, 2000))
    console.log(JSON.stringify({ stage: 'idle', ...process.memoryUsage() }))
    assert.equal(reads, held.length)
  } else {
    const cancel = new AbortController()
    const pending = compileColdDisplay(query, cancel.signal, undefined)
    cancel.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    const compiled = await compileColdDisplay(query, new AbortController().signal, undefined)
    assert.ok(compiled?.parts.size, 'compiler did not return pages')
    const cache = new TranscriptPages()
    const expected = new TranscriptPages()
    for (const offset of [undefined, 0, 61, 250]) {
      const request = { ...query, offset }
      const result = await cache.read('session', request, async () => compiled)
      const reference = await expected.read('session', request, () => buildDisplayRows(JSON.parse(body).messages, query))
      assert.deepEqual(result.rows, reference.rows)
      assert.deepEqual(result.directory?.entries, reference.directory?.entries)
    }
    const { TranscriptPageStore } = await import('./transcriptPageStore')
    const open = TranscriptPageStore.open
    try {
      TranscriptPageStore.open = () => {
        throw new Error('storage unavailable')
      }
      const transient = new TranscriptPages()
      const result = await transient.read('session', query, async () => compiled)
      assert.deepEqual(result.rows, (await cache.read('session', query, async () => compiled)).rows)
    } finally {
      TranscriptPageStore.open = open
    }
    const detail = await readAndBuildTranscriptAsync(query.session, 'balanced', true)
    assert.deepEqual(
      detail.rawMessages.map((message) => message.uuid),
      raw.map((message) => message.uuid),
    )
    if (raw.length > 2000) assert.ok(continuations > 0)
    const before = reads
    const first = await readTranscriptRange(query)
    await new Promise((resolve) => setTimeout(resolve, 800))
    const older = await readTranscriptRange({ ...query, offset: 0, knownDirectory: first.directoryId })
    assert.equal(first.directoryId, older.directoryId)
    assert.equal(older.start, 0)
    assert.equal(older.directory, undefined)
    assert.equal(reads, before + 1)
    cache.clear()
    expected.clear()
  }
  console.log('Transcript compiler passed')
} finally {
  server.close()
  server.closeAllConnections()
}
