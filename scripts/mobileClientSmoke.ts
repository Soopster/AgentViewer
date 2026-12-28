// The phone app's network code (mobile/src/api), run under Bun against a small server that behaves like the real one.
import assert from 'node:assert/strict'
import { createClient, ApiError, type Fetch } from '../mobile/src/api/client'
import { keepStream, type Connection } from '../mobile/src/api/liveStream'
import { pair, parsePairingLink } from '../mobile/src/api/pairing'
import { buildRows, splitCode } from '../mobile/src/api/rows'
import { sendTurn, steerTurn } from '../mobile/src/api/session'
import { createSseParser, type SseFrame } from '../mobile/src/api/sse'
import { mergeWindow, prependPage } from '../mobile/src/api/transcript'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Session, SessionMessage } from '../lib/types'

declare const Bun: { serve(options: { port: number; idleTimeout: number; fetch(request: Request): Promise<Response> }): { port: number; stop(force: boolean): Promise<void> } }
const fetcher = fetch as unknown as Fetch
const until = async (check: () => boolean, what: string) => {
  for (let at = 0; at < 100; at++) { if (check()) return; await sleep(50) }
  assert.fail(`Timed out waiting for ${what}`)
}

// Pairing links
const token = 'a+b/c='
const page = `https://mac.tail.ts.net/pair#token=${encodeURIComponent(token)}`
assert.deepEqual(parsePairingLink(` ${page}\n`), { origin: 'https://mac.tail.ts.net', token })
assert.deepEqual(parsePairingLink(`brumby://pair?url=${encodeURIComponent(page)}`), { origin: 'https://mac.tail.ts.net', token })
for (const bad of ['', 'https://mac/other#token=x', 'http://192.168.1.4:3000/pair#token=x', 'https://trusted.example@evil.example/pair#token=x', 'brumby://pair?url=%E0%A4%A', 'javascript:alert(1)']) {
  assert.throws(() => parsePairingLink(bad), Error, bad)
}

// Frames split anywhere, CRLF included, come out whole
const wire = 'event: a\r\ndata: {"x":"é"}\r\n\r\n: comment\n\nevent: b\ndata: [DONE]\n\n'
for (let size = 1; size < wire.length; size++) {
  const frames: SseFrame[] = []
  const parse = createSseParser(frame => frames.push(frame))
  for (let at = 0; at < wire.length; at += size) parse(wire.slice(at, at + size))
  assert.deepEqual(frames, [{ event: 'a', data: { x: 'é' } }, { event: 'b', data: '[DONE]' }], `pieces of ${size}`)
}

// Transcript windows
const say = (uuid: string, text = uuid, type: 'user' | 'assistant' = 'assistant') => ({ type, uuid, session_id: 's', parent_tool_use_id: null, message: { role: type, content: [{ type: 'text', text }] } }) as SessionMessage
const held = mergeWindow(null, { offset: 10, total: 13, messages: [say('k'), say('l'), say('m')] })!
const grown = mergeWindow(held, { offset: 12, total: 14, messages: [say('m', 'more'), say('n')] })!
assert.deepEqual(grown.messages.map(message => message.uuid), ['k', 'l', 'm', 'n'])
assert.equal(grown.offset, 10)
assert.equal(mergeWindow(held, { offset: 20, total: 21, messages: [say('z')] }), null, 'a gap is not papered over')
assert.equal(mergeWindow(held, { offset: 11, total: 13, messages: [say('other'), say('m')] }, true), null, 'a rewritten transcript is read again')
assert.equal(mergeWindow(held, { offset: 0, total: 1, messages: [say('new')], replace: true })!.messages.length, 1)
assert.equal(mergeWindow(held, { offset: 10, total: 13, messages: [say('k', 'edited')] })!.messages.length, 3, 'a short window keeps the rows after it')
assert.equal(prependPage(held, { offset: 8, total: 13, messages: [say('i'), say('j')] })!.offset, 8)
assert.equal(prependPage(held, { offset: 7, total: 13, messages: [say('i')] }), null)

// Rows
assert.deepEqual(splitCode('a\n```ts\nconst x = 1\n```\nb').map(part => [part.code, part.text, part.language]), [[false, 'a', ''], [true, 'const x = 1', 'ts'], [false, 'b', '']])
const tool = (type: 'assistant' | 'user', content: unknown) => ({ ...say(type), uuid: `${type}-tool`, type, message: { role: type, content } }) as SessionMessage
const rows = buildRows([
  say('u1', 'Fix it', 'user'), say('a1', 'On **it**'),
  tool('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls  -la' } }, { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/a' } }]),
  tool('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'no such file', is_error: true }]),
])
assert.deepEqual(buildRows([say('u', 'Fix it\n\n<agent_viewer_project_memory>\nsecret\n</agent_viewer_project_memory>', 'user')]).map(row => row.kind === 'user' && row.text), ['Fix it'], 'added context is not shown as typed')
assert.deepEqual(rows.map(row => row.kind), ['user', 'text', 'tool', 'tool'])
assert.deepEqual(rows.slice(2).map(row => row.kind === 'tool' && [row.summary, row.state]), [['ls -la', 'failed'], ['/a', 'running']])
assert.equal(new Set(rows.map(row => row.key)).size, rows.length, 'a native list refuses duplicate keys')

// Against a server
const sessionId = 'session/1'
let used = false
let connections = 0
const bodies: Record<string, unknown>[] = []
const events = (frames: string[], hold = false) => new Response(new ReadableStream({
  async start(controller) {
    for (const frame of frames) { controller.enqueue(new TextEncoder().encode(frame)); await sleep(5) }
    if (!hold) controller.close()
  },
}), { headers: { 'Content-Type': 'text/event-stream' } })
const server = Bun.serve({
  port: 0, idleTimeout: 30,
  async fetch(request) {
    const url = new URL(request.url)
    const auth = request.headers.get('authorization')
    if (url.pathname === '/api/remote/handshake') {
      if (used || auth !== `Bearer ${token}`) return Response.json({ error: 'spent' }, { status: 401 })
      used = true
      return Response.json({ ok: true, scope: 'full' }, { headers: { 'Set-Cookie': `agent_viewer_remote_token=${encodeURIComponent('id.secret=')}; Path=/; HttpOnly` } })
    }
    if (auth !== 'Bearer id.secret=') return Response.json({ error: 'Forbidden' }, { status: 403 })
    assert.equal(request.headers.get('cookie'), null)
    if (url.pathname === '/live') {
      connections += 1
      // First dies silently, second closes, third stays.
      return events([`event: tick\ndata: ${connections}\n\n`], connections !== 2)
    }
    if (request.method === 'POST') bodies.push(await request.json() as Record<string, unknown>)
    if (url.pathname.endsWith('/actions')) return Response.json({ ok: true, result: { delivered: bodies.at(-1)!.message === 'yes' } })
    if (url.pathname === `/api/sessions/${encodeURIComponent(sessionId)}/messages`) {
      return bodies.at(-1)!.message === 'fail'
        ? events(['event: heartbeat\ndata: {}\n\n', 'event: error\ndata: {"error":"Out of credit"}\n\n'])
        : events(['event: heartbeat\ndata: {}\n\n', 'event: session\ndata: {"sessionId":"real"}\n\n'])
    }
    return new Response('<html>', { status: 502 })
  },
})
const origin = `http://localhost:${server.port}`
const link = `${origin}/pair#token=${encodeURIComponent(token)}`
const machine = await pair(fetcher, link, 'smoke')
assert.equal(machine.credential, 'id.secret=')
assert.equal(machine.scope, 'full')
await assert.rejects(pair(fetcher, link, 'smoke'), /already used/)
const client = createClient(machine, fetcher)
await assert.rejects(client.json('/other'), (error: unknown) => error instanceof ApiError && error.status === 502)

const states: Connection[] = []
const ticks: unknown[] = []
const stop = keepStream({ client, path: () => '/live', stallMs: 500, onFrame: frame => ticks.push(frame.data), onConnection: state => states.push(state) })
await until(() => ticks.length === 3, 'a stream that died and one that closed to be opened again')
stop()
await sleep(100)
assert.equal(connections, 3)
assert.deepEqual([...new Set(states)], ['connecting', 'live'], 'one dropped connection is not reported as offline')

const refused: Connection[] = []
const stopRefused = keepStream({ client: createClient({ origin, credential: 'revoked' }, fetcher), path: () => '/live', stallMs: 500, onFrame: () => {}, onConnection: state => refused.push(state) })
await until(() => refused.includes('refused'), 'a revoked phone to be told')
stopRefused()

const session: Session = { sessionId, provider: 'claude', cwd: '/w', isPending: true }
const seen: string[] = []
const hooks = { signal: new AbortController().signal, onAccepted: () => seen.push('accepted'), onSession: (id: string) => seen.push(id) }
await sendTurn(client, session, 'hello', hooks)
assert.deepEqual(seen, ['accepted', 'real'])
const sent = bodies.at(-1)!
assert.equal(sent.detachOnClientAbort, true, 'the turn outlives the phone')
assert.equal(sent.manualPermissions, true, 'a phone never starts a turn that approves itself')
assert.equal(sent.isPendingSession, true)
await assert.rejects(sendTurn(client, session, 'fail', hooks), /Out of credit/)
assert.equal(await steerTurn(client, session, 'yes'), true)
assert.equal(await steerTurn(client, session, 'no'), false)
assert.equal(bodies.at(-1)!.allowInterrupt, false, 'steering never ends the turn instead')
void server.stop(true)
console.log('mobile client smoke passed')
