import assert from 'node:assert/strict'
import { appendFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// @ts-ignore Bun provides standalone module mocks.
import { mock } from 'bun:test'
import type { NextRequest } from 'next/server'
import { codexTranscriptRefresh } from '../lib/web/codexTranscriptRefresh'

const dir = await mkdtemp(join(tmpdir(), 'codex-web-stream-'))
const path = join(dir, 'metadata-only')
const abort = new AbortController()
const sessionId = 'external-thread'
let reads = 0
const messages = Array.from({ length: 30 }, (_, i) => ({ uuid: String(i), message: { content: String(i) } }))
mock.module('../lib/providerRequest', () => ({
  withProviderRequest: (_req: unknown, _provider: unknown, _body: unknown, run: () => unknown) => run(),
}))
mock.module('../lib/codexThreads', () => ({
  readCodexThread: async (id: string, includeTurns: boolean) => {
    assert.equal(id, sessionId)
    assert.equal(includeTurns, false)
    return { path }
  },
}))
mock.module('../lib/sessionBackend', () => ({
  readViewSessionInfo: async () => null,
  listViewSessionMessageWindow: async (_id: string, { offset }: { offset: number }) => {
    reads++
    return { offset, total: messages.length, messages: messages.slice(offset) }
  },
}))
// A separate client writes the thread. No notification reaches this process.
mock.module('../lib/codexHarness', () => ({
  subscribeToCodexEvents: () => ({
    events: (async function* () {
      await new Promise((resolve) => abort.signal.addEventListener('abort', resolve))
    })(),
    close() {},
  }),
}))
mock.module('../lib/claudeHarness', () => ({ subscribeToClaudeEvents() {} }))
mock.module('../lib/opencodeHarness', () => ({ subscribeToOpenCodeEvents() {} }))
mock.module('../lib/liveSessionHarness', () => ({ subscribeToLiveSessionEvents() {} }))
try {
  await writeFile(path, '')
  const check = codexTranscriptRefresh(async () => path)
  assert.equal(await check(0), true)
  assert.equal(await check(1500), false)
  assert.equal(await check(30000), true)
  assert.equal(await codexTranscriptRefresh(async () => null)(), true)
  assert.equal(await codexTranscriptRefresh(async () => path + '-absent')(), true)
  const { GET } = await import('../app/api/sessions/[sessionId]/messages/events/route')
  const response = await GET(
    new Request('http://localhost/messages/events?provider=codex&tail=1', {
      signal: abort.signal,
      headers: { 'Accept-Encoding': 'gzip, deflate, br' },
    }) as NextRequest,
    { params: Promise.resolve({ sessionId }) },
  )
  assert.equal(response.headers.get('content-encoding'), null)
  const reader = response.body!.getReader()
  const frame = async () => {
    const data = new TextDecoder().decode((await reader.read()).value)
    assert.match(data, /^event: messages/)
    return JSON.parse(data.split('data: ')[1])
  }
  const deadline = setTimeout(() => abort.abort(), 8000)
  assert.equal((await frame()).messages.length, 30)
  await new Promise((resolve) => setTimeout(resolve, 3300))
  assert.equal(reads, 2, 'idle metadata checks must not repeatedly load the transcript')
  messages.push({ uuid: 'new', message: { content: 'external reply' } })
  await appendFile(path, 'changed')
  const update = await frame()
  assert.equal(update.offset, 30)
  assert.deepEqual(update.messages, [messages[30]])
  assert.equal(reads, 3)
  clearTimeout(deadline)
  console.log('Codex SSE delivered an external append without notifications, reload or reconnect')
} finally {
  abort.abort()
  await rm(dir, { recursive: true, force: true })
}
