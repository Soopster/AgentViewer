// The session archive: deriving, incremental scans, reports, redaction and the CLI.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Session, SessionMessage } from '../lib/types'

const directory = mkdtempSync(path.join(tmpdir(), 'archive-smoke-'))
process.env.BRUMBY_ARCHIVE_DIR = directory
process.chdir(directory)

const { deriveRecord } = await import('../lib/archive/derive')
const { scanArchive, scanStatus } = await import('../lib/archive/scanner')
const { readArchive } = await import('../lib/archive/store')
const { buildReport, concurrency, REPORT_VIEWS } = await import('../lib/archive/reports')
const { encodeFrame, handleSyncMessage, serveSync } = await import('../lib/chatSync/host')
const { syncPlatform } = await import('../editors/chrome-chat-sync/sync.js')
const { reviewRows } = await import('../lib/archive/insights')
const { fuseHits, parseSearch } = await import('../lib/panels/semanticSearch')
const { reportMarkdown } = await import('../lib/archive/format')
const { reportLines } = await import('../lib/archive/lines')
const { squarify } = await import('../lib/archive/treemap')
const { exportSession } = await import('../lib/archive/export')

// Assembled so this file holds nothing a scanner would flag.
const KEY = ['ghp', 'q9XfR2mT7wKcV4bNzL8aHdJ3sPyE6uGt1oWi'].join('_')
const now = Date.now()
const at = (minutes: number) => new Date(now - 60 * 60_000 + minutes * 60_000).toISOString()
let seq = 0
const message = (type: 'user' | 'assistant', content: unknown, minutes: number, extra: Record<string, unknown> = {}): SessionMessage => ({
  type,
  uuid: `u${++seq}`,
  session_id: 's1',
  parent_tool_use_id: null,
  timestamp: at(minutes),
  provider: 'claude',
  message: { role: type, content, ...extra } as never,
})
const tool = (n: number, minutes: number) => [
  message('assistant', [{ type: 'tool_use', id: `t${n}`, name: 'Bash', input: { command: 'npm test' } }], minutes),
  message('user', [{ type: 'tool_result', tool_use_id: `t${n}`, content: 'boom', is_error: true }], minutes),
]
const transcript: SessionMessage[] = [
  message('user', `Fix the build. Token ${KEY}`, 0),
  message(
    'assistant',
    [
      { type: 'text', text: 'Editing.' },
      { type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: '/repo/src/a.ts', old_string: 'a', new_string: 'b' } },
    ],
    1,
    { id: 'api1', model: 'claude-sonnet-4-5', usage: { input_tokens: 1000, output_tokens: 500 } },
  ),
  message('user', [{ type: 'tool_result', tool_use_id: 'e1', content: 'ok' }], 1),
  ...tool(1, 2),
  ...tool(2, 2),
  ...tool(3, 3),
  message('user', "No, that's wrong. Don't edit that file.", 30),
  message('assistant', [{ type: 'text', text: 'Reverted.' }], 31),
]

const record = deriveRecord({ key: 'claude:s1', provider: 'claude', sessionId: 's1', title: 'Fix the build', cwd: '/repo', modified: now }, transcript, now)
assert.equal(record.prompts, 2)
assert.equal(record.tools.Bash.calls, 3)
assert.equal(record.tools.Bash.errors, 3)
assert.equal(record.tools.Bash.repeats, 2, 'the same call again, in a later message')
assert.equal(record.sequences[0].ending, 'abandoned')
assert.equal(
  record.days.reduce((sum, day) => sum + day.user, 0),
  2,
)
assert.equal(record.edits[0].path, 'src/a.ts')
assert.equal(record.intervals.length, 2, 'a long pause splits the activity')
assert.equal(record.usage[0].input, 1000)
assert.ok((record.usage[0].cost ?? 0) > 0)
assert.deepEqual(record.friction.map((item) => item.kind).sort(), ['correction', 'tool-failures'])
assert.equal(record.secrets.length, 1)
assert.ok(!JSON.stringify(record).includes(KEY), 'a record never holds a secret value')

assert.deepEqual(
  concurrency([
    { start: 0, end: 10 },
    { start: 5, end: 15 },
    { start: 20, end: 30 },
  ]),
  { peak: 2, at: 5, activeMs: 25, agentMs: 30 },
)

// Incremental scans: unchanged sessions are not re-read, deleted ones leave, a failed provider keeps its own.
const session = (id: string, modified: number, provider = 'claude'): Session =>
  ({ sessionId: id, provider, summary: 'Fix the build', lastModified: modified, cwd: '/repo' }) as Session
let listed = [session('s1', 1), session('s2', 1), session('c1', 1, 'codex')]
let failed: 'codex'[] = []
const reads: string[] = []
const source = {
  list: async () => ({ sessions: listed, failed }),
  messages: async (item: Session) => {
    reads.push(item.sessionId)
    return transcript
  },
}
await scanArchive({ source })
assert.deepEqual(reads.sort(), ['c1', 's1', 's2'])
reads.length = 0
listed = [session('s1', 2)]
failed = ['codex']
await scanArchive({ source })
assert.deepEqual(reads, ['s1'])
assert.deepEqual(Object.keys((await readArchive()).records).sort(), ['claude:s1', 'codex:c1'])
assert.ok(!readFileSync(path.join(directory, 'records.json'), 'utf8').includes(KEY))

const records = Object.values((await readArchive()).records)
const scan = { running: false, done: 0, total: 0, finishedAt: now, errors: 0 }
const markdown = (
  report: 'usage' | 'dashboard' | 'activity' | 'quality' | 'edits' | 'secrets',
  view?: string,
  cwd?: string,
  options?: Record<string, string>,
) => reportMarkdown(buildReport(records, { report, view, cwd, options }, scan, now))
assert.match(markdown('usage'), /\*\*Total Cost:\*\* \$/)
assert.match(markdown('usage'), /Top sessions by cost/)
assert.match(markdown('usage', 'coverage'), /\| claude \| 1 \| 1 \| 100% \|/)
assert.match(markdown('activity'), /\*\*Peak concurrency:\*\* 2/)
assert.match(markdown('activity', undefined, undefined, { measure: 'user' }), /## User messages/)
assert.match(markdown('dashboard'), /\*\*Sessions:\*\* 2/)
assert.match(markdown('dashboard', 'shape'), /Session archetypes/)
assert.match(markdown('dashboard', 'tools'), /\| Bash \| 6 \| 75% \| 100%/)
assert.match(markdown('dashboard', 'agents'), /Agent comparison/)
assert.match(markdown('dashboard', 'outcomes'), /Turn on Git totals/)
assert.match(markdown('quality', 'patterns'), /Tools failing across sessions/)
const health = reportMarkdown(buildReport(records, { report: 'session', session: { provider: 'claude', sessionId: 's1' } }, scan, now))
assert.match(health, /Observed tool sequences/)
assert.match(health, /Bash → /)
assert.match(markdown('usage', undefined, undefined, { compareA: 'claude-sonnet-4-5' }), /Usage & costs/)
assert.match(markdown('quality'), /Grade distribution/)
// Every panel draws at wide and narrow terminal widths without overrunning.
for (const report of ['usage', 'dashboard', 'activity', 'quality', 'edits', 'secrets', 'session'] as const) {
  for (const width of [60, 130]) {
    for (const view of REPORT_VIEWS[report])
      for (const row of reportLines(
        buildReport(records, { report, view: view.id, session: { provider: 'claude', sessionId: 's1' } }, scan, now),
        width,
        new Set(['sequence:0', 'repo\nsrc/a.ts']),
      )) {
        assert.ok(Array.from(row.spans.map((part) => part.text).join('')).length <= width, `${report} overruns ${width}`)
      }
  }
}
const blocksOf = (report: 'usage' | 'activity', options?: Record<string, string>) => buildReport(records, { report, options }, scan, now).blocks
const attribution = blocksOf('usage').find((block) => block.kind === 'treemap')
assert.ok(attribution?.kind === 'treemap' && attribution.items[0].pick?.control === 'project', 'an attribution slice narrows to its project')
const activity = blocksOf('activity')
const concurrent = activity.find((block) => block.kind === 'chart')
assert.ok(concurrent?.kind === 'chart' && concurrent.series.every((series) => series.name === 'Interactive' || series.name === 'Automated'))
for (const weigh of ['minutes', 'cost']) {
  const breakdown = blocksOf('activity', { weigh }).find((block) => block.kind === 'bars')
  assert.ok(breakdown?.kind === 'bars' && breakdown.rows.length)
  for (const row of breakdown.rows) assert.ok(Math.abs(row.parts!.reduce((sum, part) => sum + part.value, 0) - row.value) < 1e-9, 'the parts add up to the bar')
}
const steps = records.find((entry) => entry.sessionId === 's1')!.sequences[0].steps
const judged = reviewRows(
  [
    { verdict: 'helped', text: 'Fixed it', calls: [1, 99] },
    { verdict: 'helped', text: 'Invented', calls: [99] },
  ],
  steps,
  records[0],
)
assert.equal(judged.length, 1, 'a conclusion that cites no shown call is dropped')
assert.equal(judged[0].children.length, 1)
const reviewed = reportMarkdown(
  buildReport(records, { report: 'session', session: { provider: 'claude', sessionId: 's1' } }, scan, now, {
    insights: [{ id: 'i', at: now, title: 'Review', text: 'Summary', session: 'claude:s1', rows: judged }],
  }),
)
assert.match(reviewed, /Model assessment/)
assert.match(reviewed, /Turn activity/)
const hit = (key: string) => ({ key, score: 1, uuid: key, role: 'user', text: key })
assert.deepEqual(
  fuseHits([hit('a'), hit('b')], [hit('c'), hit('b')]).map((entry) => entry.key),
  ['b', 'a', 'c'],
  'found both ways ranks first',
)
assert.match(markdown('dashboard', 'overview', undefined, { hour: '0', weekday: '0' }), /Dashboard/)
const busyHours = records.flatMap((entry) => entry.days.flatMap((day) => day.hours.flatMap((count, hour) => (count ? [hour] : []))))
const quiet = Array.from({ length: 24 }, (_, hour) => hour).find((hour) => !busyHours.includes(hour))!
assert.match(markdown('dashboard', 'overview', undefined, { hour: String(quiet) }), /\*\*Sessions:\*\* 0/, 'an hour nobody worked leaves no session')
const spawned = deriveRecord({ key: 'claude:s9', provider: 'claude', sessionId: 's9', title: 'Spawn', cwd: '/repo', modified: now }, [
  {
    type: 'assistant',
    uuid: 'a',
    session_id: 's9',
    parent_tool_use_id: null,
    timestamp: new Date(now - 60_000).toISOString(),
    message: {
      role: 'assistant',
      content: [
        { type: 'text', text: 'Looking' },
        { type: 'tool_use', id: 't1', name: 'Task', input: {} },
      ],
    },
  },
  {
    type: 'user',
    uuid: 'b',
    session_id: 's9',
    parent_tool_use_id: null,
    timestamp: new Date(now - 30_000).toISOString(),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'done' }] },
  },
] as never)
assert.deepEqual(spawned.subagentRuns, [[now - 60_000, now - 30_000]])
assert.equal(
  spawned.days.reduce((total, day) => total + day.chars, 0),
  'Looking'.length,
)
const withSubagent = buildReport([spawned], { report: 'activity' }, scan, now).blocks.find((block) => block.kind === 'chart')
assert.ok(withSubagent?.kind === 'chart' && withSubagent.series.some((series) => series.name === 'Subagents'))
const elsewhere = [records[0], { ...records[1], machine: 'laptop' }]
const only = (machine: string) => buildReport(elsewhere, { report: 'usage', options: { machine } }, scan, now).subtitle
assert.match(only('laptop'), /1 sessions/)
assert.match(only('local'), /1 sessions/)
assert.match(only(''), /2 sessions/)
assert.deepEqual(parseSearch('tyre pressure project:Shop since:2d', now), { text: 'tyre pressure', project: 'shop', since: now - 2 * 86_400_000 })
// Browser sync: only new or changed conversations are fetched, over native messaging frames.
const stored = '11111111-2222-3333-4444-555555555555'
const detail = {
  uuid: stored,
  name: 'From the browser',
  updated_at: '2026-01-02T00:00:00Z',
  chat_messages: [{ sender: 'human', text: 'hello', created_at: '2026-01-01T00:00:00Z' }],
}
const asked: string[] = []
const get = async (url: string) => {
  asked.push(url)
  if (url === '/api/organizations')
    return [
      { uuid: stored, capabilities: ['chat'] },
      { uuid: '../../etc', capabilities: ['chat'] },
    ]
  if (url.includes('chat_conversations_v2')) return { data: [{ uuid: stored, updated_at: detail.updated_at }], has_more: false }
  return detail
}
const sync = () => syncPlatform({ source: 'claude-ai', get, host: handleSyncMessage, pause: async () => {} })
assert.deepEqual(await sync(), { checked: 1, copied: 1, failed: 0 })
assert.deepEqual(await sync(), { checked: 1, copied: 0, failed: 0 }, 'a kept conversation is not fetched again')
assert.ok(!asked.some((url) => url.includes('..')), 'an id that is not a UUID is never put in a path')
const replies: Buffer[] = []
const frames = Buffer.concat([
  encodeFrame({ type: 'wanted', source: 'claude-ai', items: [{ id: stored, updatedAt: Date.parse('2026-02-01') }] }),
  encodeFrame({ type: 'wanted', source: 'nope', items: [] }),
])
await serveSync(
  (async function* () {
    yield frames.subarray(0, 3)
    yield frames.subarray(3)
  })(),
  (frame) => replies.push(frame),
)
assert.deepEqual(
  replies.map((frame) => JSON.parse(frame.subarray(4).toString())),
  [{ wanted: [stored] }, { error: 'Unknown source.' }],
)
const treemap = squarify([5, 3, 2], 100, 50)
assert.ok(Math.abs(treemap.reduce((sum, rect) => sum + rect.width * rect.height, 0) - 5000) < 1e-6)
assert.match(markdown('quality', 'friction'), /Correction/)
assert.match(markdown('edits'), /src\/a\.ts/)
assert.match(markdown('secrets'), /github-token/)
assert.ok(!markdown('secrets').includes(KEY))
assert.match(markdown('usage', undefined, '/elsewhere'), /0 sessions on record/)
assert.match(markdown('usage', undefined, '/repo/.worktrees/x'), /2 sessions on record/, 'a worktree is its repository')

const exported = await exportSession(
  { provider: 'claude', sessionId: 's1', title: 'Fix the build', includeTools: true, target: 'file', format: 'markdown' },
  { cwd: directory, messages: transcript },
)
const written = readFileSync(exported.location!, 'utf8')
assert.ok(exported.redacted >= 1 && !written.includes(KEY))
assert.match(written, /\*\*Tool: Bash\*\*/)

const bin = new URL('../bin/brumby-report.ts', import.meta.url).pathname
const run = (...args: string[]) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8', cwd: directory, env: process.env })
assert.match(run('quality', '--no-scan').stdout, /# Session quality/)
assert.equal(JSON.parse(run('usage', '--no-scan', '--json').stdout).report, 'usage')
assert.match(run('statusline', '--range', '7d').stdout, /^\$\d.* sessions\n$/)
assert.equal(run('usage', '--view', 'nope').status, 2)
assert.equal(run('nope').status, 2)

// The web server scans in a process of its own, shows its progress, and scans here when it cannot.
const { writeFileSync } = await import('node:fs')
const { runReportProcess } = await import('../lib/ownProcess')
const entry = path.join(directory, 'entry.mjs')
const progress: unknown[] = []
writeFileSync(
  entry,
  `console.log('noise'); console.log(JSON.stringify({ running: true, done: 1, total: 2, errors: 0 })); console.log(JSON.stringify({ args: process.argv.slice(2), next: process.env.NEXT_RUNTIME ?? null, done: 2, total: 2, errors: 1 }))`,
)
const environment = { bin: process.env.BRUMBY_BIN, next: process.env.NEXT_RUNTIME }
Object.assign(process.env, { BRUMBY_BIN: entry, NEXT_RUNTIME: 'nodejs' })
assert.equal(await runReportProcess(['scan'], (value) => progress.push(value)), true)
assert.deepEqual(progress, [
  { running: true, done: 1, total: 2, errors: 0 },
  { args: ['report', 'scan'], next: null, done: 2, total: 2, errors: 1 },
])
await scanArchive()
assert.equal(scanStatus().done, 2, 'the web server scanned its own way')
writeFileSync(entry, 'process.exit(3)')
assert.equal(await runReportProcess([], () => {}), false, 'a scan that failed was taken for one that ran')
delete process.env.BRUMBY_BIN
assert.equal(await runReportProcess([], () => {}), false)
for (const [name, value] of [
  ['BRUMBY_BIN', environment.bin],
  ['NEXT_RUNTIME', environment.next],
] as const) {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

rmSync(directory, { recursive: true, force: true })
console.log('Archive smoke: PASS')
process.exit(0)
