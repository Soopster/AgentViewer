// A file Claude changes from the shell shows its diff: live, after a reload
// (where the SDK drops the sidecar) and in both transcript formats.
import { DARK_THEME } from '../tui/theme'
import assert from 'node:assert/strict'
import { applyClaudeLiveToolResults, extractClaudeStreamToolResults, normalizeClaudeHistoryMessages } from '../lib/claudeMapper'
import { noteShellEdit, onShellEditNote } from '../lib/claudeShellEditNotes'
import { claudeShellEditsDue, claudeShellEditsOwed, hydrateClaudeShellEdits, type ReadEntries } from '../lib/claudeShellEdits'
import { attachShellFileChanges, readShellFileChanges } from '../lib/shellFileChanges'
import { buildThreadedMessages } from '../lib/threading'
import type { ApiMessage, ToolResultBlock } from '../lib/types'
import { streamFileUpdateData } from '../components/message-item/streamModel'
import { formatTranscriptCards } from '../tui/format'
import { buildPierreDiffView } from '../tui/opentui/pierreDiffView'
import {
  cardDiffView,
  renderedBodyLines,
  streamToolSummaryName,
  streamToolSummarySegments,
  visibleCardsForTranscriptView,
} from '../tui/opentui/app/transcriptRows'

const report = {
  stdout: 'grep output',
  stderr: '',
  bashEditDiff: {
    moreFiles: 2,
    files: [
      { filePath: '/repo/a.ts', hunks: [{ oldStart: 4, oldLines: 9, newStart: 4, newLines: 9, lines: [' keep', '-old', '+new', '+more'] }] },
      { filePath: '/repo/b.ts', created: true, hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 1, lines: ['+hello'] }] },
      { filePath: '/repo/c.ts', deleted: true, hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 0, lines: ['-bye'] }] },
      { filePath: '/repo/x.ts\n+forged', hunks: [{ oldStart: 1, newStart: 1, lines: ['+x'] }] },
    ],
  },
}
const changes = readShellFileChanges(report)!
assert.deepEqual(
  changes.files.map((file) => [file.path, file.kind, file.added, file.removed]),
  [
    ['/repo/a.ts', 'update', 2, 1],
    ['/repo/b.ts', 'create', 1, 0],
    ['/repo/c.ts', 'delete', 0, 1],
  ],
)
assert.equal(changes.more, 3, 'files without a usable diff are counted, never dropped silently')
assert.match(changes.files[0]!.diff, /@@ -4,2 \+4,3 @@/, 'hunk counts come from the lines')
for (const bad of [null, 'Error: exit 1', {}, { bashEditDiff: {} }, { bashEditDiff: { files: [] } }]) assert.equal(readShellFileChanges(bad), undefined)
const parsed = buildPierreDiffView(changes.files.map((file) => file.diff).join('\n'), 'k')!
assert.equal(parsed.files?.length, 3, 'every file of one command parses')

const use = (id: string, command: string) => ({
  type: 'assistant',
  uuid: `a-${id}`,
  session_id: 's',
  message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] },
})
const result = (id: string) => ({
  type: 'user',
  uuid: `r-${id}`,
  session_id: 's',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'grep output' }] },
})
const block = (id: string): ToolResultBlock => ({ type: 'tool_result', tool_use_id: id, content: '' })
assert.equal(attachShellFileChanges([block('a'), block('b')], report)[0]!.fileChanges, undefined, 'an ambiguous sidecar belongs to no call')

const live = extractClaudeStreamToolResults({ ...result('w'), tool_use_result: report })
assert.equal(live[0]!.fileChanges?.files.length, 3)
const pending = buildThreadedMessages(normalizeClaudeHistoryMessages([use('w', 'python3 fix.py')]))
const liveCards = formatTranscriptCards(applyClaudeLiveToolResults(pending, live))
assert.equal(liveCards[0]!.category, 'diff', 'a streaming card shows the diff too')

const raw = [use('w', 'python3 fix.py'), result('w'), use('r', 'cat a.ts'), result('r'), use('n', 'python3 noop.py'), result('n')]
const reads: number[] = []
const read: ReadEntries = async (_id, _sub, visit) => {
  reads.push(1)
  visit({ ...result('w'), toolUseResult: report })
  visit({ ...result('n'), toolUseResult: { stdout: '' } })
}
const history = await hydrateClaudeShellEdits('s1', normalizeClaudeHistoryMessages(raw), read)
const kept = (history[1]!.message as ApiMessage).content as ToolResultBlock[]
assert.equal(kept[0]!.fileChanges?.files.length, 3, 'a reload keeps the diff')
await hydrateClaudeShellEdits('s1', normalizeClaudeHistoryMessages(raw), read)
assert.equal(reads.length, 1, 'a call already looked up is not looked up again')
await hydrateClaudeShellEdits('s2', normalizeClaudeHistoryMessages(raw.slice(2, 4)), read)
assert.equal(reads.length, 1, 'a command that only reads costs no second pass')
let failures = 0
const broken: ReadEntries = async () => {
  failures += 1
  throw new Error('gone')
}
for (let i = 0; i < 2; i++) assert.equal((await hydrateClaudeShellEdits('s3', normalizeClaudeHistoryMessages(raw), broken)).length, 6)
assert.equal(failures, 2, 'a failed lookup is tried again')

// A running turn: passes are spaced out, and none is missed.
let passes = 0
const slow: ReadEntries = async (_id, _sub, visit) => {
  passes += 1
  await new Promise((resolve) => setTimeout(resolve, 60))
  for (let i = 0; i < 40; i++) visit({ ...result(`c${i}`), toolUseResult: report })
}
const turn = (calls: number, done = false) =>
  normalizeClaudeHistoryMessages([
    ...Array.from({ length: calls }, (_, i) => [use(`c${i}`, 'python3 fix.py'), result(`c${i}`)]).flat(),
    ...(done ? [{ type: 'assistant', uuid: 'end', session_id: 's', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } }] : []),
  ])
const shown = async (calls: number, done = false, session = 'live') =>
  (await hydrateClaudeShellEdits(session, turn(calls, done), slow, true)).filter((message) =>
    ((message.message as ApiMessage).content as ToolResultBlock[]).some((part) => part.fileChanges),
  ).length
assert.equal(await shown(1), 1, 'opening a session looks everything up')
assert.equal(await shown(2), 1)
assert.equal(passes, 1, 'the next command waits')
assert.ok(claudeShellEditsOwed('live') && !claudeShellEditsDue('live') && claudeShellEditsDue('live', performance.now() + 60_000))
assert.equal((await hydrateClaudeShellEdits('live', turn(3), slow)).length, 6)
assert.equal(passes, 2, 'a read that is not repeated never waits')
assert.equal(await shown(4), 3)
assert.equal(await shown(4, true), 4, 'the end of the turn is looked up at once')
assert.equal(claudeShellEditsOwed('live'), false)
assert.equal(await shown(12), 4, 'many waiting calls do not cut the wait short')
assert.equal(await shown(12, true), 12)

// In a transcript that takes long to pass over, one line of text is not taken for the end at once.
passes = 0
const slowest: ReadEntries = async (...args) => {
  await new Promise((resolve) => setTimeout(resolve, 60))
  await slow(...args)
}
const long = (calls: number, done = false) => hydrateClaudeShellEdits('long', turn(calls, done), slowest, true)
await long(1)
await long(2)
assert.ok(
  !claudeShellEditsDue('long', performance.now() + 30_000) && claudeShellEditsDue('long', performance.now() + 61_000),
  'a long session is passed over about once a minute',
)
await long(2, true)
assert.equal(passes, 1, 'a pause between two commands was looked up at once')
assert.ok(claudeShellEditsOwed('long') && claudeShellEditsDue('long', performance.now() + 16_000), 'the end of a long turn waits a minute')

// A turn that runs here says what its commands did, so its transcript is not read again for them.
const heard: string[] = []
const stopListening = onShellEditNote((note) => {
  heard.push(note.callId)
})
const frame = (id: string, extra: object) => ({
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
  tool_use_result: { stdout: 'ok', stderr: '', ...extra },
})
passes = 0
noteShellEdit('own', frame('c0', {}))
assert.deepEqual(heard, [], 'a stream that has shown no diff yet proves nothing')
noteShellEdit('own', frame('c0', report))
noteShellEdit('own', frame('c1', {}))
assert.deepEqual(heard, ['c0', 'c1'])
assert.equal(await shown(2, true, 'own'), 1)
assert.equal(passes, 0, 'both calls are known')
assert.equal(await shown(3, true, 'own'), 2)
assert.equal(passes, 1, 'a call nobody heard of is still looked up')
stopListening()

const threaded = buildThreadedMessages(history)
const card = formatTranscriptCards(threaded).find((entry) => entry.category === 'diff')!
assert.deepEqual(card.fileEdits, [
  { path: '/repo/a.ts', added: 2, removed: 1 },
  { path: '/repo/b.ts', added: 1, removed: 0 },
  { path: '/repo/c.ts', added: 0, removed: 1 },
])
assert.equal(streamToolSummaryName(card), 'filechange')
const label = streamToolSummarySegments(card, DARK_THEME)
  .map((segment) => segment.text)
  .join('')
assert.ok(label.includes('Update(/repo/a.ts) +2 files'), label)
// The view sorts files its own way, so the label names the file its rows start with.
const unsorted = attachShellFileChanges([block('u')], {
  bashEditDiff: {
    files: ['z.ts', 'a.ts'].map((name) => ({ filePath: `/repo/${name}`, created: true, hunks: [{ oldStart: 0, newStart: 1, lines: [`+${name}`] }] })),
  },
})
const created = formatTranscriptCards([
  {
    uuid: 'u',
    role: 'assistant',
    provider: 'claude',
    blocks: [{ type: 'tool_thread', toolUse: { type: 'tool_use', id: 'u', name: 'Bash', input: { command: 'python3 x.py' } }, result: unsorted[0] }],
  },
] as never)[0]!
const firstRow = cardDiffView(created, false)!.rows.find((row) => row.tone === 'addition')!.text
assert.ok(
  streamToolSummarySegments(created, DARK_THEME)
    .map((segment) => segment.text)
    .join('')
    .includes(`Create(/repo/${firstRow}) +1 file`),
)
assert.ok(cardDiffView(card, false)?.rows.some((row) => row.text.includes('more')))
const body = renderedBodyLines(card, true, 20, false)
  .map((line) => line.text)
  .join('\n')
assert.ok(body.includes('$ python3 fix.py') && body.includes('grep output') && body.includes('3 more changed files'), body)
assert.equal(formatTranscriptCards(threaded).filter((entry) => entry.category === 'diff').length, 1, 'other commands stay commands')
assert.ok(visibleCardsForTranscriptView(formatTranscriptCards(threaded), 'stream').some((entry) => entry.category === 'diff'))

const thread = threaded.flatMap((message) => message.blocks).find((entry) => entry.type === 'tool_thread' && entry.toolUse.id === 'w')
const web = streamFileUpdateData(thread as Parameters<typeof streamFileUpdateData>[0])!
assert.deepEqual([web.additions, web.deletions, web.preview.length > 0], [3, 2, true])
console.log('claude shell edits smoke passed')
