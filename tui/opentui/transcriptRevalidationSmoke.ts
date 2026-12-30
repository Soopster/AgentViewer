// Loopback transport and the real threading worker. No provider account.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tuiHistoryResponse } from '../../lib/web/tuiHistory'
import { jsonWithEtag } from '../../lib/web/etagJson'
import type { Session, SessionMessage } from '../../lib/types'
import { readAndBuildTranscriptAsync, retainTranscriptSession } from './threadingWorkerClient'

const session = { sessionId: 'etag', provider: 'codex' } as Session
const row = (i: number, content = 'row ' + i + ' ' + 'sample '.repeat(80)): SessionMessage => ({
  session_id: session.sessionId,
  uuid: 'm' + i,
  type: 'user',
  parent_tool_use_id: null,
  message: { role: 'user', content },
})
const messages = Array.from({ length: 6000 }, (_, i) => row(i))
let requests = 0,
  bytes = 0,
  unchanged = 0,
  metadata = 0
let tags = true
let writer = true
const server = createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost')
  if (!url.pathname.endsWith('/messages')) {
    res.end(JSON.stringify({ info: { sessionId: session.sessionId, summary: String(++metadata) } }))
    return
  }
  requests++
  const offset = Number(url.searchParams.get('offset'))
  const limit = Math.min(2000, Number(url.searchParams.get('limit')))
  const payload = { offset, total: messages.length, messages: messages.slice(offset, offset + limit), externalWriter: writer }
  const validator = req.headers['if-none-match']
  const request = new Request(url, {
    headers: {
      'If-None-Match': validator ?? '',
      'X-Tui-Resume': String(req.headers['x-tui-resume'] ?? '0'),
    },
  })
  const reply = tags && url.searchParams.has('history') ? tuiHistoryResponse(request, { ...payload, messages }, limit) : jsonWithEtag(request, payload)
  if (reply.headers.has('X-Tui-History')) res.setHeader('X-Tui-History', '1')
  if (tags) res.setHeader('ETag', reply.headers.get('ETag')!)
  res.statusCode = reply.status
  if (reply.status === 304) unchanged++
  const body = await reply.text()
  bytes += Buffer.byteLength(body)
  res.end(body)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const address = server.address()
assert.ok(address && typeof address === 'object')
process.env.BRUMBY_ATTACH = 'http://127.0.0.1:' + address.port
const release = retainTranscriptSession(session)
const read = () => readAndBuildTranscriptAsync(session, 'balanced', true)
try {
  const first = await read()
  const pages = requests
  assert.ok(pages > 1)
  bytes = requests = 0
  const timings: number[] = []
  for (let i = 0; i < 10; i++) {
    const start = performance.now()
    const result = await read()
    timings.push(performance.now() - start)
    assert.equal(result.transcriptCards, first.transcriptCards)
    assert.equal(result.info?.summary, String(i + 2))
    assert.equal(result.externalWriter, true)
  }
  timings.sort((a, b) => a - b)
  console.log(JSON.stringify({ requests, bytes, unchanged, medianMs: (timings[4]! + timings[5]!) / 2, rss: process.memoryUsage.rss() }))
  assert.equal(requests, 10)
  assert.equal(unchanged, requests)
  assert.equal(bytes, 0)
  messages[3100] = row(3100, 'middle change')
  const edited = await read()
  assert.deepEqual(edited.rawMessages[3100], messages[3100])
  assert.equal(edited.rawMessages[0]?.uuid, 'm0')
  bytes = requests = 0
  messages.push(row(messages.length))
  const appended = await read()
  assert.equal(appended.rawMessages.length, messages.length)
  assert.equal(appended.rawMessages.at(-1)?.uuid, 'm6000')
  console.log(JSON.stringify({ appendRequests: requests, appendBytes: bytes }))
  assert.equal(requests, 1)
  assert.ok(bytes < 64000)
  const index = messages.length - 1
  messages[index] = row(index, 'latest output')
  assert.deepEqual((await read()).rawMessages[index], messages[index])
  // Cross a block boundary, then edit the old prefix and append together.
  while (messages.length < 6017) messages.push(row(messages.length))
  bytes = requests = 0
  const crossed = await read()
  assert.equal(requests, 1)
  assert.ok(bytes < 64000)
  assert.deepEqual(crossed.rawMessages.at(-1), messages.at(-1))
  messages[0] = row(0, 'oldest changed during append')
  messages.push(row(messages.length))
  const rewritten = await read()
  assert.deepEqual(rewritten.rawMessages[0], messages[0])
  assert.deepEqual(rewritten.rawMessages.at(-1), messages.at(-1))
  writer = false
  assert.equal((await read()).externalWriter, false)
  messages.length = 1800
  assert.equal((await read()).rawMessages.length, 1800)
  tags = false
  messages[0] = row(0, 'no tags')
  assert.deepEqual((await read()).rawMessages[0], messages[0])
  console.log('Attached transcript revalidation passed')
} finally {
  release()
  server.close()
  server.closeAllConnections()
}
