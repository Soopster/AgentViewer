// Cost of code against a real index and a real repository: a turn's cost is
// split at prompts and shared by its edits by line weight, a rewritten line's
// value moves from surviving to discarded, a turn with no edits is
// unattributed, unknown usage is unpriced rather than $0, and edits outside the
// repository are left out.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { SessionMessage } from '../lib/types'

const workspace = await realpath(await mkdtemp(path.join(tmpdir(), 'linecost-smoke-')))
process.chdir(workspace)
const repo = path.join(workspace, 'repo')
const outside = path.join(workspace, 'elsewhere')
await mkdir(path.join(repo, 'src'), { recursive: true })
await mkdir(path.join(repo, 'lib'), { recursive: true })
await mkdir(outside, { recursive: true })
execFileSync('git', ['init', '-q'], { cwd: repo })

const A = ['  const a1 = loadConfig(path)', '  const a2 = validate(a1)', '  const a3 = normalize(a2)']
const A3_NEW = '  const a3 = normalizeStrict(a2)'
const B = '  export const retries = defaultRetries()'
const B_NEW = '  export const retries = configuredRetries()'
const C = '  registerPlugin(piPlugin)'
await writeFile(path.join(repo, 'src', 'a.ts'), [A[0], A[1], A3_NEW, ''].join('\n'))
await writeFile(path.join(repo, 'src', 'b.ts'), [B_NEW, ''].join('\n'))
await writeFile(path.join(repo, 'lib', 'c.ts'), [C, ''].join('\n'))
await writeFile(path.join(outside, 'x.ts'), 'const outsideTheRepo = 1\n')

const { syncPersistedSessions, syncPersistedSessionMessages } = await import('../lib/sessionPersistence')
const now = Date.now()
const MIN = 60_000
let seq = 0
const msg = (sessionId: string, type: 'user' | 'assistant', content: unknown, extra: Record<string, unknown> = {}): SessionMessage => ({
  type,
  uuid: `${sessionId}-${seq++}`,
  session_id: sessionId,
  parent_tool_use_id: null,
  timestamp: new Date(now - 100 * MIN + seq * MIN).toISOString(),
  message: { role: type, content, ...extra } as SessionMessage['message'],
})
const edit = (file: string, oldText: string, newText: string) => ({
  type: 'tool_use',
  id: `t${seq++}`,
  name: 'Edit',
  input: { file_path: file, old_string: oldText, new_string: newText },
})
const usage = (input: number, output: number) => ({ input_tokens: input, output_tokens: output })

await syncPersistedSessions([
  { sessionId: 's1', provider: 'claude', cwd: repo, summary: 'Config loader', lastModified: now },
  { sessionId: 's2', provider: 'codex', cwd: repo, summary: 'Stricter config', lastModified: now },
  { sessionId: 's3', provider: 'pi', cwd: path.join(repo, 'lib'), summary: 'Plugin', lastModified: now },
  { sessionId: 's4', provider: 'claude', cwd: repo, summary: 'Docs', lastModified: now },
])
const D = '  documentThePublicSurface()'
await writeFile(path.join(repo, 'lib', 'd.ts'), [D, ''].join('\n'))
// s1, turn 1: $0.03 at Opus 4.5 prices, shared 3:1 by a 3-line edit and a 1-line edit. Turn 2 edits nothing: $0.025 unattributed.
await syncPersistedSessionMessages('claude', 's1', [
  msg('s1', 'user', 'write the config loader'),
  msg(
    's1',
    'assistant',
    [edit(path.join(repo, 'src', 'a.ts'), 'x', A.join('\n')), edit('src/b.ts', 'y', B), edit(path.join(outside, 'x.ts'), 'z', 'const outsideTheRepo = 1')],
    { model: 'claude-opus-4-5', usage: usage(1000, 1000) },
  ),
  msg('s1', 'user', 'what does validate do?'),
  msg('s1', 'assistant', [{ type: 'text', text: 'It checks the schema.' }], { model: 'claude-opus-4-5', usage: usage(0, 1000) }),
])
// s2: $0.04 at GPT-5 prices, shared 1:1 by two one-line rewrites of s1's lines.
await syncPersistedSessionMessages('codex', 's2', [
  msg('s2', 'user', 'make normalization strict and read retries from config'),
  msg('s2', 'assistant', [edit(path.join(repo, 'src', 'a.ts'), A[2], A3_NEW), edit(path.join(repo, 'src', 'b.ts'), B, B_NEW)], {
    model: 'gpt-5-codex',
    usage: usage(0, 4000),
  }),
])
// s3: no usage recorded at all (relative path from a subdirectory cwd).
await syncPersistedSessionMessages('pi', 's3', [
  msg('s3', 'user', 'register the plugin'),
  msg('s3', 'assistant', [edit('c.ts', 'w', C)], { model: 'some-model' }),
])

// s4: one API message written as two rows (text, then the edit), each repeating its usage: $0.025 once, not twice.
await syncPersistedSessionMessages('claude', 's4', [
  msg('s4', 'user', 'document it'),
  msg('s4', 'assistant', [{ type: 'text', text: 'Adding docs.' }], { id: 'msg_split', model: 'claude-opus-4-5', usage: usage(0, 1000) }),
  msg('s4', 'assistant', [edit(path.join(repo, 'lib', 'd.ts'), 'v', D)], { id: 'msg_split', model: 'claude-opus-4-5', usage: usage(0, 1000) }),
])

const { readLineCostReport, readFileLineCost } = await import('../lib/lineCost/service')
const { groupFiles } = await import('../lib/lineCost/model')
const report = await readLineCostReport(repo)
const near = (actual: number, expected: number, what: string) => assert(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} != ${expected}`)
const file = (rel: string) => {
  const found = report.files.find((entry) => entry.path === rel)
  assert(found, `${rel} missing from ${report.files.map((entry) => entry.path).join(', ')}`)
  return found
}

assert.equal(report.sessions, 4)
near(file('lib/d.ts').spent, 0.025, 'a split API message counted once')
// Outside the repository is not this repository's cost.
assert(!report.files.some((entry) => entry.path.includes('x.ts')), 'an edit outside the repository was counted')
// a.ts: s1's 3-line share ($0.0225) of which 2 lines survive ($0.015), plus s2's line ($0.02), all surviving.
const a = file('src/a.ts')
near(a.spent, 0.0425, 'a.ts spent')
near(a.surviving, 0.035, 'a.ts surviving')
near(a.discarded, 0.0075, 'a.ts discarded')
assert.equal(a.rewrites, 0)
// b.ts: s1's line ($0.0075, relative path) was rewritten whole by s2 ($0.02): one rewrite.
const b = file('src/b.ts')
near(b.spent, 0.0275, 'b.ts spent')
near(b.surviving, 0.02, 'b.ts surviving')
assert.equal(b.rewrites, 1, 'an edit with no surviving lines is a rewrite')
// c.ts: no usage, so unpriced — not $0 of value.
const c = file('lib/c.ts')
assert.equal(c.unpricedEdits, 1, 'an edit with no recorded usage was priced')
assert.equal(c.spent, 0)
// The no-edit turn is unattributed, never put on a file.
near(report.totals.unattributed, 0.025, 'unattributed')
near(report.totals.spent, 0.095, 'total spent')
assert.equal(report.totals.unpricedEdits, 1)
assert.deepEqual(
  report.coverage.find((entry) => entry.provider === 'pi'),
  { provider: 'pi', turns: 1, pricedTurns: 0 },
)
// Directory rollup sums its files; models are named.
const groups = groupFiles(report.files, 1)
near(groups.find((group) => group.key === 'src/')!.spent, 0.07, 'src/ rollup')
assert.equal(groups.find((group) => group.key === 'src/')!.topModel, 'gpt-5-codex')
assert.deepEqual(report.models.map((entry) => entry.model).sort(), ['claude-opus-4-5', 'gpt-5-codex'])
// One file by path, from any directory.
near((await readFileLineCost('src/a.ts', repo))!.surviving, 0.035, 'file lookup')
// Cached until the file changes; a change is seen.
assert.equal(await readLineCostReport(repo), report, 'an unchanged repository was recomputed')
await writeFile(path.join(repo, 'src', 'a.ts'), [A[0], A3_NEW, ''].join('\n'))
near(file.call(null, 'src/a.ts').surviving, 0.035, 'old report object is unchanged')
const after = await readLineCostReport(repo)
assert.notEqual(after, report, 'a changed file was served from cache')
near(after.files.find((entry) => entry.path === 'src/a.ts')!.surviving, 0.0275, 'surviving after a line was deleted')

console.log(
  'Cost of code: turns split at prompts, shared by line weight; rewrites discarded, no-edit turns unattributed, unknown usage unpriced, outside files excluded, cache follows the disk.',
)
