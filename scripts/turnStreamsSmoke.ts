// What ends a turn's stream, for the providers whose own signals are easy to misread: a Codex error it is
// already retrying, an OpenCode tool that runs quietly in another folder, and a Copilot turn of many steps.
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createSseFrameReader, type SseFrame } from '../lib/composerStream'

const root = mkdtempSync(path.join(tmpdir(), 'brumby-turn-streams-'))
const cwd = path.join(root, 'work')
mkdirSync(cwd)
process.chdir(cwd)
process.env.CODEX_HOME = path.join(root, 'codex-home')
mkdirSync(process.env.CODEX_HOME)

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function read(response: Response, onFrame: (frame: SseFrame) => void = () => {}) {
  assert.equal(response.status, 200)
  const frames: SseFrame[] = []
  const sse = createSseFrameReader()
  const decoder = new TextDecoder()
  const reader = response.body!.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) return frames
    for (const frame of sse.push(decoder.decode(value, { stream: true }))) {
      frames.push(frame)
      onFrame(frame)
    }
  }
}

// Codex: the connection drops, Codex says it will retry, and the reply follows.
{
  const bin = path.join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(
    path.join(bin, 'codex'),
    `#!/usr/bin/env node
if (!process.argv.includes('app-server')) { console.log('codex-cli 0.158.0'); process.exit(0) }
const send = message => process.stdout.write(JSON.stringify(message) + '\\n')
const threadId = 'thread-1', turnId = 'turn-1'
const thread = { id: threadId, cwd: process.cwd(), turns: [], status: { type: 'idle' }, createdAt: 1, updatedAt: 1 }
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method } = JSON.parse(line)
  if (id === undefined) return
  if (method !== 'turn/start') return send({ id, result: method === 'thread/resume' ? { thread, model: 'gpt-test' } : method === 'thread/read' ? { thread } : { data: [], thread } })
  send({ id, result: { turn: { id: turnId, status: 'inProgress', items: [] } } })
  const note = (method, params, at) => setTimeout(() => send({ method, params: { threadId, turnId, ...params } }), at)
  note('error', { error: { message: 'Reconnecting... 1/5' }, willRetry: true }, 50)
  note('item/agentMessage/delta', { itemId: 'm', delta: 'Recovered.' }, 200)
  note('turn/completed', { turn: { id: turnId, status: 'completed', items: [] } }, 300)
})
`,
  )
  chmodSync(path.join(bin, 'codex'), 0o755)
  process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`
  const { createCodexStream } = await import('../lib/extensions/providers/codex/runtime')
  const frames = await read(await createCodexStream('thread-1', new AbortController().signal, { message: 'hello', provider: 'codex', model: 'gpt-test' }))
  assert.deepEqual(
    frames.filter((frame) => frame.event === 'error'),
    [],
    'an error Codex recovers from does not end the turn',
  )
  assert.equal(frames.filter((frame) => frame.event === 'turn-retry').length, 1, 'the client is told it is retrying')
  assert.ok(
    frames.some((frame) => frame.data.includes('Recovered.')),
    'and the reply arrives',
  )
}

// OpenCode: a tool runs without a word for longer than the idle check allows, in a folder that is not the server's.
{
  const directory = '/work/elsewhere'
  const statusAsked: Array<string | null> = []
  let events: http.ServerResponse | undefined
  let busy = true
  const publish = (type: string, properties: unknown) => events?.write(`data: ${JSON.stringify({ directory, payload: { type, properties } })}\n\n`)
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const json = (value: unknown) => {
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(value))
    }
    if (url.pathname === '/global/event') {
      events = response
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      return publish('session.status', { sessionID: 'ses_1', status: { type: 'busy' } })
    }
    if (url.pathname === '/session/status') {
      const asked = url.searchParams.get('directory')
      statusAsked.push(asked)
      return json(asked === directory && busy ? { ses_1: { type: 'busy' } } : {})
    }
    if (url.pathname === '/session/ses_1') return json({ id: 'ses_1', directory, version: '1.17.0', title: 't', time: { created: 1, updated: 1 } })
    if (url.pathname.startsWith('/api')) {
      response.writeHead(404)
      return response.end()
    }
    json(request.method === 'GET' && url.pathname === '/session' ? [] : {})
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  process.env.OPENCODE_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const { createOpenCodeStream } = await import('../lib/extensions/providers/opencode/runtime')
  // The idle check waits 30s. Run the clock 20 times faster for it.
  const now = Date.now,
    timeout = globalThis.setTimeout,
    started = now()
  Date.now = () => started + (now() - started) * 20
  globalThis.setTimeout = ((run: () => void, ms = 0, ...args: []) => timeout(run, ms >= 20_000 ? ms / 20 : ms, ...args)) as typeof setTimeout
  let ended = false
  statusAsked.length = 0
  const reading = read(await createOpenCodeStream('ses_1', new AbortController().signal, { message: 'run it', provider: 'opencode', cwd: directory })).then(
    (frames) => {
      ended = true
      return frames
    },
  )
  await wait(3_600)
  assert.ok(statusAsked.length >= 1, 'the idle check ran')
  assert.equal(ended, false, `a quiet tool does not end the turn (status asked for ${statusAsked.join(', ')})`)
  // And it still ends one whose last event was lost.
  busy = false
  await Promise.race([reading, wait(4_000)])
  assert.equal(ended, true, 'a turn the server no longer runs ends')
  Date.now = now
  globalThis.setTimeout = timeout
  events?.destroy()
  server.close()
}

// Copilot: the journal of a turn that uses a tool, read at every point of it. Only the last ends the turn.
{
  const { findCopilotHistoryCompletion } = await import('../lib/extensions/providers/copilot/runtime')
  type Events = Parameters<typeof findCopilotHistoryCompletion>[0]
  const event = (type: string, data: Record<string, unknown> = {}, agentId?: string) => ({ type, data, id: type, ...(agentId ? { agentId } : {}) })
  const journal = [
    event('user.message', { content: 'go' }),
    event('assistant.turn_start', { turnId: '0' }),
    event('assistant.message', { messageId: 'a', content: 'First', toolRequests: [{ toolCallId: 't' }] }),
    event('tool.execution_start', { toolCallId: 't' }),
    event('assistant.turn_start', { turnId: '0' }, 'child'),
    event('assistant.message', { messageId: 'c', content: 'of a sub-agent' }, 'child'),
    event('assistant.turn_end', { turnId: '0' }, 'child'),
    event('tool.execution_complete', { toolCallId: 't', success: true }),
    event('assistant.turn_end', { turnId: '0' }),
    event('assistant.turn_start', { turnId: '1' }),
    event('assistant.message', { messageId: 'b', content: 'Last' }),
    event('assistant.turn_end', { turnId: '1' }),
  ] as unknown as Events
  for (let length = 1; length < journal.length; length++) {
    assert.equal(findCopilotHistoryCompletion(journal.slice(0, length), 0, true), null, `not over after ${journal[length - 1]!.type} (${length})`)
  }
  assert.equal(findCopilotHistoryCompletion(journal, 0, true)?.data.messageId, 'b')
}
console.log('Turn streams: a Codex retry, a quiet OpenCode tool and a Copilot step do not end the turn')
process.exit(0)
