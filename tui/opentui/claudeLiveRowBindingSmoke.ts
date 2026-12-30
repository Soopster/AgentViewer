import assert from 'node:assert/strict'
import { formatTranscriptCard } from '../format'
import { heldComposerMessages, indexComposerMessages, visibleComposerMessages } from '../../lib/composerTranscript'
import type { ThreadedMessage } from '../../lib/threading'
import { mergeLiveCards } from './app/liveCards'
import { applyLiveToolResult, bindClaudeLiveRows, updateLiveToolThreadInput } from './app/liveStream'
import type { SessionMessage } from '../../lib/types'
import { rawDocument } from './rawTranscript'
import { liveMessageSessionKey } from './liveTranscriptState'

// A transcript read in the middle of a Claude turn (switching session and back)
// already holds the blocks the stream drew. Each must stay one row, in order.
const text = (uuid: string, value: string): ThreadedMessage => ({
  uuid,
  sessionId: 's',
  provider: 'claude',
  role: 'assistant',
  blocks: [{ type: 'text', text: value }],
})
const tool = (uuid: string, id: string, result?: string): ThreadedMessage => ({
  uuid,
  sessionId: 's',
  provider: 'claude',
  role: 'assistant',
  blocks: [
    {
      type: 'tool_thread',
      toolUse: { type: 'tool_use', id, name: 'Bash', input: { command: `echo ${id}` } },
      result: result ? { type: 'tool_result', tool_use_id: id, content: result } : null,
    },
  ],
})
const owner = liveMessageSessionKey(text('x', 'x'))!
const frame = (uuid: string, block: object, extra: object = {}) => ({ type: 'assistant', uuid, message: { content: [block] }, ...extra })

let live = [text('live-claude-assistant:0', 'Measuring'), tool('live-tool:a', 'a')]
assert.equal(bindClaudeLiveRows(live, frame('child', { type: 'text' }, { parent_tool_use_id: 'agent' }), owner), live, "a subagent's reply is not this row")
assert.equal(bindClaudeLiveRows(live, frame('other', { type: 'text' }), 'another session'), live, 'another session keeps its rows')
live = bindClaudeLiveRows(live, frame('saved-text', { type: 'text', text: 'Measuring' }), owner)
live = bindClaudeLiveRows(live, frame('saved-a', { type: 'tool_use', id: 'a' }), owner)
live = updateLiveToolThreadInput([...live, tool('live-tool:b', 'b')], 'b', { command: 'echo final' })
live = bindClaudeLiveRows(live, frame('saved-b', { type: 'tool_use', id: 'b' }), owner)
live = [...live, text('live-claude-assistant:0', 'Next message')]
assert.deepEqual(
  live.map((message) => message.uuid),
  ['saved-text', 'saved-a', 'saved-b', 'live-claude-assistant:0'],
)

let saved = [text('saved-text', 'Measuring'), tool('saved-a', 'a'), text('saved-note', 'A saved row between'), tool('saved-b', 'b')]
const shown = () =>
  mergeLiveCards(
    saved.map((message) => formatTranscriptCard(message)),
    visibleComposerMessages(live, indexComposerMessages(saved)).map((message) => formatTranscriptCard(message)),
    live.map((message) => message.uuid),
  )
const keys = ['saved-text', 'saved-a', 'saved-note', 'saved-b', 'live-claude-assistant:0']
assert.deepEqual(
  shown().map((card) => card.key),
  keys,
  'each block is drawn once, in the saved order',
)

// The read is not repeated while the stream is owned, so results come from the live row.
live = heldComposerMessages(live, indexComposerMessages(saved))
live = applyLiveToolResult(live, { type: 'tool_result', tool_use_id: 'a', content: 'result of a' })
assert.deepEqual(
  shown().map((card) => card.key),
  keys,
)
assert.match(JSON.stringify(shown()[1]!.expandedLines), /result of a/, 'a result that lands after the read reaches the saved row')

// Compacting mid-turn: the saved transcript starts again at the boundary, without what the turn did before.
live = [...live.slice(0, 3), text('boundary', 'Compacted'), text('after', 'Carrying on'), tool('saved-c', 'c'), text('live-claude-assistant:0', 'Newest')]
saved = [text('boundary', 'Compacted'), text('summary', 'Summary'), text('after', 'Carrying on')]
live = heldComposerMessages(live, indexComposerMessages(saved))
assert.deepEqual(
  shown().map((card) => card.key),
  ['saved-text', 'saved-a', 'saved-b', 'boundary', 'summary', 'after', 'saved-c', 'live-claude-assistant:0'],
  'what the turn did before it was compacted stays above what it did after',
)
const rows = [
  { type: 'user', uuid: 'summary' },
  { type: 'assistant', uuid: 'after' },
].map((row) => ({
  ...row,
  session_id: 's',
  message: { role: row.type, content: row.type === 'user' ? 'This session is being continued from a previous conversation that ran out of context.' : 'x' },
  parent_tool_use_id: null,
})) as SessionMessage[]
assert.equal(rawDocument({ rawMessages: rows }).progress(500).settled, true, 'a turn compacted on the way is recognised as saved')
console.log('Claude live rows take their saved uuids: a mid-turn read shows each block once')
