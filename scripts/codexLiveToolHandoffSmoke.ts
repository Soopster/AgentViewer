import assert from 'node:assert/strict'
import { normalizeCodexStreamThreadedMessage } from '../lib/codexMapper'
import { indexComposerMessages, visibleComposerMessages, upsertComposerMessage } from '../lib/composerTranscript'
import { appendCodexLiveToolOutput } from '../tui/opentui/app/liveStream'
import { runTranscriptCards } from '../tui/opentui/app/derived/transcriptCards'
import { commandActivityPreview, visibleCardsForTranscriptView } from '../tui/opentui/app/transcriptRows'
import { BUILTIN_VIEW_SPECS } from '../tui/viewSpec'
import { DARK_THEME } from '../tui/theme'
import { formatTranscriptCard } from '../tui/format'
import { buildTaskRegistry } from '../lib/taskRegistry'
import type { ThreadedMessage } from '../lib/threading'
const session = { provider: 'codex' as const, sessionId: 'thread', cwd: '/tmp', lastModified: 1 }
const item = {
  type: 'commandExecution',
  id: 'command',
  command: 'git status --short',
  cwd: '/tmp',
  status: 'inProgress',
  source: 'agent',
  commandActions: [],
  aggregatedOutput: '',
  exitCode: null,
  durationMs: null,
}
const tool = normalizeCodexStreamThreadedMessage({ type: 'codex_item_started', threadId: 'thread', turnId: 'turn', item })!
assert.ok(tool)
let live: ThreadedMessage[] = [tool]
const polled = { ...tool }
const output = (delta: string) => {
  live = appendCodexLiveToolOutput(live, { type: 'codex_command_output_delta', threadId: 'thread', turnId: 'turn', itemId: 'command', delta }, session)
}
const text = () =>
  live
    .flatMap((message) => message.blocks)
    .flatMap((block) => (block.type === 'tool_thread' && typeof block.result?.content === 'string' ? [block.result.content] : []))
    .join('')
output('first output\n')
live = visibleComposerMessages(live, indexComposerMessages([polled]))
assert.equal(live.length, 1, 'a polled tool with the same ID must not evict the streaming tool')
output('second output\n')
assert.equal(text(), 'first output\nsecond output\n', 'polling must not discard output already streamed')
const thinking: ThreadedMessage = {
  role: 'assistant',
  uuid: 'turn:thinking',
  sessionId: 'thread',
  provider: 'codex',
  blocks: [{ type: 'thinking', thinking: 'Inspecting output', reasoning: { startedAt: 1000 } }],
}
live = upsertComposerMessage(live, thinking)
const cards = runTranscriptCards({
  liveTranscriptMessagesForSession: visibleComposerMessages(live, indexComposerMessages([polled])),
  baseAndBridgeTranscriptCards: [formatTranscriptCard(polled)],
  showToolCalls: true,
  liveTurnStartedAt: 1000,
  latestBaseAndBridgeTimestamp: 0,
  density: 'balanced',
  baseTaskContext: { activeForms: new Map(), taskRegistry: buildTaskRegistry([]) },
})
assert.equal(cards.length, 2, 'thinking updates retain the one tool row in place without duplication')
assert.match(cards[0].expandedLines.map((line) => line.text).join('\n'), /first output[\s\S]*second output/)
const runningPreview = commandActivityPreview([cards[0]], DARK_THEME)!
assert.equal(runningPreview.status, 'running', 'partial output must not turn Running into Ran')
assert.deepEqual(
  runningPreview.output.map((line) => line.text),
  ['first output', 'second output'],
)
live = visibleComposerMessages(live, indexComposerMessages(live))
output('third output\n')
assert.equal(text(), 'first output\nsecond output\nthird output\n', 'even a caught-up poll must retain the live accumulator until turn settlement')
const done = normalizeCodexStreamThreadedMessage({
  type: 'codex_item_completed',
  threadId: 'thread',
  turnId: 'turn',
  item: { ...item, status: 'completed', aggregatedOutput: text(), exitCode: 0, durationMs: 20 },
})!
live = upsertComposerMessage(live, done)
assert.equal(live.filter((message) => message.uuid === tool.uuid).length, 1, 'tool completion updates the existing tool row')
assert.match(text(), /third output/)
assert.equal(commandActivityPreview([formatTranscriptCard(done)], DARK_THEME)?.status, 'complete')
const nativeExplorations = [
  { type: 'search', command: 'rg fixture', query: 'fixture', path: null },
  { type: 'read', command: 'cat file.ts', name: 'file.ts', path: '/tmp/file.ts' },
  { type: 'listFiles', command: 'ls src', path: 'src' },
]
const explored = nativeExplorations.map((action, index) =>
  formatTranscriptCard(
    normalizeCodexStreamThreadedMessage({
      type: 'codex_item_completed',
      threadId: 'thread',
      turnId: 'turn',
      item: { ...item, id: `explore-${index}`, command: action.command, commandActions: [action], status: 'completed', exitCode: 0 },
    })!,
  ),
)
const sequence = [...explored, formatTranscriptCard(done)]
assert.equal(visibleCardsForTranscriptView(sequence, 'codex').length, 1, 'the Codex digest groups all command activity')
const grouped = visibleCardsForTranscriptView(sequence, { ...BUILTIN_VIEW_SPECS.codex, commandDigest: false })
assert.equal(grouped.length, 2, 'exploration groups stop before a regular command')
const exploration = commandActivityPreview(explored, DARK_THEME)!
assert.equal(exploration.status, 'explored')
assert.deepEqual(
  exploration.output.map((line) => line.text),
  ['Search fixture', 'Read file.ts'],
)
assert.equal(exploration.hidden, 1)
const failed = formatTranscriptCard(
  normalizeCodexStreamThreadedMessage({
    type: 'codex_item_completed',
    threadId: 'thread',
    turnId: 'turn',
    item: { ...item, status: 'failed', aggregatedOutput: 'fixture failed', exitCode: 128 },
  })!,
)
const failure = commandActivityPreview([failed], DARK_THEME)!
assert.equal(failure.status, 'failed')
assert.match(failure.heading.map((segment) => segment.text).join(''), /^Exited \(status 128\)/)
assert.equal(failure.output[0].text, 'fixture failed')
console.log('Codex tool handoff: polled IDs, incremental output, thinking updates and completion preserve live tool rows')
