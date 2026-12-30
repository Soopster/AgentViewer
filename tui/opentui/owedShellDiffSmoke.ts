// A diff left for later while a turn runs is shown even when the transcript never grows again
// (the turn was interrupted, or waits for an answer).
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Session } from '../../lib/types'

const home = realpathSync(mkdtempSync(join(tmpdir(), 'brumby-owed-')))
process.env.CLAUDE_CONFIG_DIR = join(home, 'claude')
process.chdir(home)
const sessionId = '00000000-0000-4000-8000-000000000001'
const folder = join(home, 'claude/projects', home.replace(/[^a-zA-Z0-9]/g, '-'))
const file = join(folder, `${sessionId}.jsonl`)
mkdirSync(folder, { recursive: true })
let parent: string | null = null
let count = 0
function entry(type: 'user' | 'assistant', content: unknown, extra: object = {}) {
  const uuid = `00000000-0000-4000-9000-${String(++count).padStart(12, '0')}`
  const line = JSON.stringify({
    type,
    uuid,
    parentUuid: parent,
    sessionId,
    cwd: home,
    version: '2.1.283',
    isSidechain: false,
    userType: 'external',
    timestamp: new Date(1_700_000_000_000 + count * 1000).toISOString(),
    message: { role: type, content, ...(type === 'assistant' && { id: `msg_${count}`, type: 'message', model: 'claude-opus-5-6' }) },
    ...extra,
  })
  parent = uuid
  return `${line}\n`
}
const call = (id: string) =>
  entry('assistant', [{ type: 'tool_use', id, name: 'Bash', input: { command: `python3 fix.py ${id}` } }]) +
  entry('user', [{ type: 'tool_result', tool_use_id: id, content: 'ok' }], {
    toolUseResult: {
      stdout: 'ok',
      stderr: '',
      bashEditDiff: { files: [{ filePath: join(home, `${id}.ts`), hunks: [{ oldStart: 1, newStart: 1, lines: ['-a', '+b'] }] }] },
    },
  })

const { TranscriptSessionLoader } = await import('./transcriptSessionLoader')
const { readTuiSessionDetailAsync, warmTranscriptAsync } = await import('./sessionDetailWorkerClient')
const session = { sessionId, provider: 'claude', cwd: home, summary: '', lastModified: 1 } as Session
const diffs = (detail: { transcriptCards?: { category: string }[] }) => detail.transcriptCards!.filter((card) => card.category === 'diff').length
try {
  // Long enough to be passed over apart from the read, and that one lookup takes a while, so the next has to wait.
  writeFileSync(
    file,
    entry('user', 'start') +
      Array.from({ length: 6000 }, (_, i) => entry(i % 2 ? 'user' : 'assistant', [{ type: 'text', text: `line ${i} `.repeat(40) }])).join('') +
      `${JSON.stringify({ type: 'file-history-snapshot', messageId: 'pad', snapshot: { pad: 'x'.repeat(17_000_000) } })}\n` +
      call('one'),
  )
  await readTuiSessionDetailAsync(session, 'balanced', true)
  await new Promise((resolve) => setTimeout(resolve, 1_300))
  assert.equal(diffs(await readTuiSessionDetailAsync(session, 'balanced', true)), 1)
  const loader = new TranscriptSessionLoader(readTuiSessionDetailAsync)
  // The first read also fills the search index, which can outlast the wait.
  let calls = 1
  let owed
  do {
    appendFileSync(file, call(`call${++calls}`))
    owed = await loader.read(session, 'balanced', true, calls)
  } while (diffs(owed) === calls && calls < 30)
  assert.deepEqual([diffs(owed), owed.provisional], [calls - 1, true], 'the newest diff waits, and says so')
  assert.equal(loader.peek(session, 'balanced', true)?.revision, undefined, 'a window asks again for a session that has not changed')
  // Where one lookup takes over 100ms, the next one waits a minute (LONG_WAIT_MS).
  const deadline = Date.now() + 90_000
  let detail = owed
  while (detail.provisional && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    detail = await loader.read(session, 'balanced', true, calls)
  }
  assert.equal(diffs(detail), calls, 'the diff arrives without another write')
  assert.equal(loader.peek(session, 'balanced', true)?.revision, calls, 'and then the session is left alone')

  // Past 16MB the first look comes without them, and so does the prefetch before it.
  const long = { ...session, sessionId: '00000000-0000-4000-8000-000000000002' }
  parent = null
  writeFileSync(
    file.replace(sessionId, long.sessionId),
    (entry('user', 'start') + call('long')).replaceAll(sessionId, long.sessionId) +
      `${JSON.stringify({ type: 'file-history-snapshot', messageId: 'pad', snapshot: { pad: 'x'.repeat(17_000_000) } })}\n`,
  )
  await warmTranscriptAsync(long, 'balanced', true)
  const first = await loader.read(long, 'balanced', true, 1)
  assert.deepEqual([diffs(first), first.provisional], [0, true], 'a long session is shown before its diffs')
  const passing = await loader.read(long, 'balanced', true, 1)
  assert.deepEqual([diffs(passing), passing.provisional], [0, true], 'a session that was only passed cost a second pass')
  await new Promise((resolve) => setTimeout(resolve, 1_300))
  const second = await loader.read(long, 'balanced', true, 1)
  assert.deepEqual([diffs(second), second.provisional ?? false], [1, false], 'the next poll brings them')
  console.log('owed shell diff smoke passed')
} finally {
  process.chdir(tmpdir())
  rmSync(home, { recursive: true, force: true })
}
process.exit(0)
