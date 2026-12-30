// A long Claude session is shown on the Web before the diffs of its shell commands are looked up:
// they follow on the same stream, wherever their rows are, and no other reader goes without them.
//
// Run with bun, over a hand-written store and the real events route.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { NextRequest } from 'next/server'
import type { ApiMessage, SessionMessage, ToolResultBlock } from '../lib/types'

const EDIT_AT = 3
const ROWS = 60
const CALLS = 21

function writeSession(configDir: string, cwd: string, padding: number): string {
  const sessionId = randomUUID()
  let parentUuid: string | null = null
  const row = (type: string, message: unknown, extra = {}) => {
    const uuid = randomUUID()
    const line = JSON.stringify({
      isSidechain: false,
      sessionId,
      cwd,
      userType: 'external',
      version: '2.1.0',
      parentUuid,
      type,
      uuid,
      timestamp: new Date(1_780_000_000_000 + lines.length * 1000).toISOString(),
      message,
      ...extra,
    })
    parentUuid = uuid
    return line
  }
  const lines: string[] = []
  lines.push(row('user', { role: 'user', content: 'Fix it' }))
  lines.push(row('assistant', { id: 'm1', type: 'message', role: 'assistant', model: 'smoke', content: [{ type: 'text', text: 'Looking' }] }))
  lines.push(
    row('assistant', {
      id: 'm2',
      type: 'message',
      role: 'assistant',
      model: 'smoke',
      content: [{ type: 'tool_use', id: 'fix', name: 'Bash', input: { command: 'python3 fix.py' } }],
    }),
  )
  lines.push(
    row(
      'user',
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'fix', content: 'done' }] },
      {
        toolUseResult: {
          stdout: 'done',
          stderr: '',
          bashEditDiff: { files: [{ filePath: `${cwd}/a.ts`, hunks: [{ oldStart: 1, newStart: 1, lines: ['-old', '+new'] }] }] },
        },
      },
    ),
  )
  while (lines.length < ROWS)
    lines.push(
      row('assistant', {
        id: `m${lines.length}`,
        type: 'message',
        role: 'assistant',
        model: 'smoke',
        content: [{ type: 'text', text: `Step ${lines.length}` }],
      }),
    )
  if (padding) lines.push(JSON.stringify({ type: 'file-history-snapshot', messageId: randomUUID(), snapshot: { pad: 'x'.repeat(padding) } }))
  const project = path.join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(project, { recursive: true })
  writeFileSync(path.join(project, `${sessionId}.jsonl`), `${lines.join('\n')}\n`)
  return sessionId
}

/** So many entries that passing over them is what a long session costs. */
function makeLong(configDir: string, cwd: string, sessionId: string) {
  const entry = `${JSON.stringify({ type: 'file-history-snapshot', messageId: 'x', snapshot: { files: { a: [1, 2, 3], b: 'x'.repeat(60) } } })}\n`
  for (let i = 0; i < 40; i++) appendFileSync(path.join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`), entry.repeat(10_000))
}

const withDiff = (messages: SessionMessage[]) =>
  messages.flatMap((message, index) => {
    const content = (message.message as ApiMessage).content
    return Array.isArray(content) && content.some((block) => (block as ToolResultBlock).fileChanges) ? [index] : []
  })

if (process.argv[2] !== 'child') {
  const directory = mkdtempSync(path.join(tmpdir(), 'diffs-follow-'))
  try {
    const config = path.join(directory, 'claude')
    const ids = [
      writeSession(config, '/tmp/diffs-follow', 17_000_000),
      writeSession(config, '/tmp/diffs-follow', 17_000_000),
      writeSession(config, '/tmp/diffs-follow', 17_000_000),
      writeSession(config, '/tmp/diffs-follow', 0),
      writeSession(config, '/tmp/diffs-follow', 0),
    ]
    makeLong(config, '/tmp/diffs-follow', ids[4]!)
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), 'child', directory, ...ids], {
      stdio: 'inherit',
      env: { ...process.env, CLAUDE_CONFIG_DIR: config },
      timeout: 60_000,
    })
    assert.equal(child.status, 0, 'diffs follow smoke child failed')
    console.log('Diffs follow smoke passed')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
} else {
  const [directory, long, passed, read, short, growing] = process.argv.slice(3) as [string, string, string, string, string, string]
  process.chdir(directory)
  const { GET } = await import('../app/api/sessions/[sessionId]/messages/events/route')
  const { listViewSessionMessages, listViewSessionMessageWindow } = await import('../lib/sessionReads')
  const { enablePreparedWindows } = await import('../lib/preparedWindows')
  const { MAPPED_MESSAGE_CACHE_MAX, writeMappedMessagesCache } = await import('../lib/mappedMessagesCache')

  type Frame = { offset: number; messages: SessionMessage[]; replace?: boolean; diffsFollow?: boolean }
  async function frames(sessionId: string, count: number | ((frame: Frame) => boolean)) {
    const abort = new AbortController()
    const response = await GET(new Request('http://localhost/messages/events?provider=claude&tail=1', { signal: abort.signal }) as NextRequest, {
      params: Promise.resolve({ sessionId }),
    })
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    const found: Frame[] = []
    let text = '',
      finished = false
    while (!finished) {
      const { value, done } = await reader.read()
      assert.ok(!done, 'the stream ended early')
      text += decoder.decode(value, { stream: true })
      const parts = text.split('\n\n')
      text = parts.pop()!
      for (const part of parts)
        if (part.startsWith('event: messages')) {
          const frame = JSON.parse(part.split('data: ')[1]!) as Frame
          found.push(frame)
          finished ||= typeof count === 'number' ? found.length >= count : count(frame)
        }
    }
    abort.abort()
    await reader.cancel().catch(() => {})
    return found
  }

  const [first, second] = await frames(long, 2)
  assert.equal(first!.messages.length, ROWS)
  assert.deepEqual(withDiff(first!.messages), [], 'a long session waited for its diffs')
  assert.equal(first!.diffsFollow, undefined, 'a server-side flag was sent to the browser')
  assert.deepEqual(withDiff(second!.messages), [0], 'the diff did not follow')
  assert.equal(second!.offset, EDIT_AT, 'rows before the first diff were sent again')
  assert.ok(!second!.replace)
  assert.equal(second!.offset + second!.messages.length, ROWS)

  const [again] = await frames(long, 1)
  assert.deepEqual(withDiff(again!.messages), [EDIT_AT], 'a diff that was looked up was left out later')

  const tail = { offset: 0, limit: 100, tail: true }
  assert.deepEqual(withDiff(await listViewSessionMessages(read, { ...tail, diffsMayFollow: true }, 'claude')), [])
  assert.deepEqual(withDiff(await listViewSessionMessages(read, tail, 'claude')), [EDIT_AT], 'a reader that does not ask again went without the diff')

  // One that was only passed is shown from what was kept of it, and still gets its diffs.
  enablePreparedWindows('smoke')
  const evict = () => {
    for (let i = 0; i < MAPPED_MESSAGE_CACHE_MAX; i++) writeMappedMessagesCache(`other-${i}`, '1', [])
  }
  const passing = async () => await listViewSessionMessageWindow(passed, { ...tail, diffsMayFollow: true }, 'claude')
  assert.deepEqual(withDiff((await frames(passed, 1))[0]!.messages), [])
  const before = await passing()
  evict()
  const back = await passing()
  assert.ok(back.diffsFollow && back.messages[0] === before.messages[0], 'a long session was read again to show it again')
  const [shown, followed] = await frames(passed, 2)
  assert.deepEqual(withDiff(shown!.messages), [])
  assert.equal(followed!.offset, EDIT_AT, 'rows that had not changed were sent again')
  assert.deepEqual(withDiff(followed!.messages), [0])
  evict()
  const whole = await passing()
  assert.ok(!whole.diffsFollow, 'the diffs were read and not kept')
  assert.deepEqual(withDiff(whole.messages), [EDIT_AT])

  assert.deepEqual(withDiff((await frames(short, 1))[0]!.messages), [EDIT_AT], 'a short session is read whole')

  // An agent at work in a long session: its diffs wait for the end of the turn, by when more rows
  // have followed than an ordinary read sends again. The reader still gets every one.
  const file = path.join(process.env.CLAUDE_CONFIG_DIR!, 'projects', '-tmp-diffs-follow', `${growing}.jsonl`)
  let parentUuid = readFileSync(file, 'utf8')
    .split('\n')
    .slice(0, ROWS)
    .map((line) => JSON.parse(line).uuid)
    .at(-1)
  const append = (type: string, message: unknown, extra = {}) => {
    const uuid = randomUUID()
    appendFileSync(
      file,
      `${JSON.stringify({ isSidechain: false, sessionId: growing, cwd: '/tmp/diffs-follow', userType: 'external', version: '2.1.0', parentUuid, type, uuid, timestamp: new Date().toISOString(), message, ...extra })}\n`,
    )
    parentUuid = uuid
  }
  const call = (id: string) => {
    append('assistant', {
      id: `m-${id}`,
      type: 'message',
      role: 'assistant',
      model: 'smoke',
      content: [{ type: 'tool_use', id, name: 'Bash', input: { command: 'python3 fix.py' } }],
    })
    append(
      'user',
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'done' }] },
      {
        toolUseResult: {
          stdout: 'done',
          stderr: '',
          bashEditDiff: { files: [{ filePath: '/tmp/a.ts', hunks: [{ oldStart: 1, newStart: 1, lines: ['-old', '+new'] }] }] },
        },
      },
    )
  }
  let rows: SessionMessage[] = [],
    step = 0,
    mostWaiting = 0,
    ended = 0
  await frames(growing, (frame) => {
    rows = [...rows.slice(0, frame.offset), ...frame.messages]
    mostWaiting = Math.max(mostWaiting, (rows.length - ROWS) / 2 + 1 - withDiff(rows).length)
    // Only once its own diffs are there: from then on a lookup has to wait.
    if (step < CALLS && withDiff(rows).length) {
      for (let i = 0; i < 7; i++) call(`later-${step++}`)
      if (step === CALLS) append('assistant', { id: 'end', type: 'message', role: 'assistant', model: 'smoke', content: [{ type: 'text', text: 'Done' }] })
    }
    return withDiff(rows).length === CALLS + 1 || (rows.length > ROWS + CALLS * 2 && ++ended > 1)
  })
  assert.equal(rows.length, ROWS + CALLS * 2 + 1)
  assert.ok(mostWaiting * 2 > 20, 'the lookups did not wait, so this shows nothing')
  assert.equal(withDiff(rows).length, CALLS + 1, 'a diff that waited never reached the reader')
  process.exit(0)
}
