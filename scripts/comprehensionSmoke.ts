// Comprehension debt against a real index and repository: agent-owned lines
// start unseen, lines a person had on screen are seen by their text (so a moved
// line stays seen and a rewritten one does not), human-written lines never
// count, and another process's notes are picked up from the shared store.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { SessionMessage } from '../lib/types'

const workspace = await realpath(await mkdtemp(path.join(tmpdir(), 'comprehension-smoke-')))
process.chdir(workspace)
const repo = path.join(workspace, 'repo')
await mkdir(path.join(repo, 'src'), { recursive: true })
execFileSync('git', ['init', '-q'], { cwd: repo })

const AGENT = ['export function retry(times: number) {', '  for (let i = 0; i < times; i++) attempt(i)', '  return reportOutcome()', '}']
const HUMAN = '// written by hand, before any agent'
const file = path.join(repo, 'src', 'retry.ts')
await writeFile(file, [HUMAN, ...AGENT, ''].join('\n'))

const { syncPersistedSessions, syncPersistedSessionMessages } = await import('../lib/sessionPersistence')
const now = Date.now()
await syncPersistedSessions([{ sessionId: 's1', provider: 'codex', cwd: repo, summary: 'Retry', lastModified: now }])
const msg = (uuid: string, type: 'user' | 'assistant', content: unknown): SessionMessage => ({
  type,
  uuid,
  session_id: 's1',
  parent_tool_use_id: null,
  timestamp: new Date(now - 60_000).toISOString(),
  message: { role: type, content } as SessionMessage['message'],
})
await syncPersistedSessionMessages('codex', 's1', [
  msg('u1', 'user', 'add retry'),
  msg('a1', 'assistant', [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: file, old_string: 'x', new_string: AGENT.join('\n') } }]),
])

const { noteCodeSeen, readComprehensionReport } = await import('../lib/comprehension/service')
const fileOf = async () => (await readComprehensionReport(repo)).files.find((entry) => entry.path === 'src/retry.ts')!

// Every agent line starts unseen; the brace is not tracked and the human line is not the agent's.
let entry = await fileOf()
assert.equal(entry.agentLines, 3, `agent lines: ${JSON.stringify(entry)}`)
assert.equal(entry.unseenLines, 3)
assert.deepEqual(entry.unseenRuns[0], { start: 1, end: 3 })
assert.equal(entry.topProvider, 'codex')

// A person reads the first two agent lines (plus the human one, which changes nothing).
assert.equal(await noteCodeSeen(file, [HUMAN, AGENT[0], AGENT[1]]), 3)
assert.equal(await noteCodeSeen(file, [AGENT[0]]), 0, 'a line already seen was recorded again')
entry = await fileOf()
assert.equal(entry.unseenLines, 1, 'seen lines still count as unseen')
assert.deepEqual(entry.unseenRuns, [{ start: 3, end: 3 }])

// Another process (the daemon, say) notes the last line through the same store.
const child = spawnSync(
  'bun',
  [
    '-e',
    `process.chdir(${JSON.stringify(workspace)}); const { noteCodeSeen } = await import(${JSON.stringify(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../lib/comprehension/service.ts'))}); console.log(await noteCodeSeen(${JSON.stringify(file)}, [${JSON.stringify(AGENT[2])}]))`,
  ],
  { encoding: 'utf-8' },
)
assert.equal(child.stdout.trim(), '1', `the other process did not record its note: ${child.stderr}`)
assert.equal(await noteCodeSeen(file, [AGENT[2]]), 0, 'a line another process recorded was appended again')
entry = await fileOf()
assert.equal(entry.unseenLines, 0, "another process's note was not read from the shared store")

// Moving a seen line keeps it seen; rewriting it makes it unseen again.
const REWRITTEN = '  return reportOutcome({ verbose: true })'
// (Re-indented, too: whitespace is not a change a reader has to read again.)
await writeFile(file, [HUMAN, `    ${AGENT[1].trim()}`, AGENT[0], REWRITTEN, '}', ''].join('\n'))
await syncPersistedSessionMessages('codex', 's1', [
  msg('u1', 'user', 'add retry'),
  msg('a1', 'assistant', [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: file, old_string: 'x', new_string: AGENT.join('\n') } }]),
  msg('u2', 'user', 'verbose outcome'),
  msg('a2', 'assistant', [{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: file, old_string: AGENT[2], new_string: REWRITTEN } }]),
  msg('a3', 'assistant', [
    { type: 'tool_use', id: 't3', name: 'Edit', input: { file_path: file, old_string: AGENT[1], new_string: `    ${AGENT[1].trim()}` } },
  ]),
])
entry = await fileOf()
assert.equal(entry.unseenLines, 1, `after a move and a rewrite: ${JSON.stringify(entry)}`)
assert.deepEqual(entry.unseenRuns, [{ start: 3, end: 3 }])
const report = await readComprehensionReport(repo)
assert.equal(report.totals.unseenLines, 1)
assert.equal(report.totals.filesFullyUnseen, 0)

// A diff view names files from the top of the checkout; from a subdirectory, the path still resolves there.
assert.equal(await noteCodeSeen('src/retry.ts', [REWRITTEN]), 0, 'a relative path with no checkout to resolve against was recorded')
assert.equal(await noteCodeSeen('src/retry.ts', [REWRITTEN], path.join(repo, 'src')), 1, 'a diff path relative to the checkout top was not recorded')
assert.equal((await readComprehensionReport(repo)).totals.unseenLines, 0)

console.log('Comprehension: agent lines start unseen, seen by text across moves and processes, unseen again once rewritten; human lines never count.')
