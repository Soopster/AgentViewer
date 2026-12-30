// Pierre reuses highlighted rows by key: two patches must never share one, and the same patch must keep its own.
import { normalizeClaudeStreamThreadedMessage } from '../lib/claudeMapper'
import { formatTranscriptCards } from '../tui/format'
import { visibleCardsForTranscriptView } from '../tui/opentui/app/transcriptRows'
import assert from 'node:assert/strict'
import { patchFiles } from '../lib/patchFiles'
import { buildThreadedMessages } from '../lib/threading'
import type { SessionMessage } from '../lib/types'

const patch = (line: string, file = 'a.ts') => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old\n+${line}\n`
const key = (text: string, at = 0) => patchFiles(text)[at]?.cacheKey
assert.ok(key(patch('one')))
assert.equal(key(patch('one')), key(patch('one')), 'the same patch keeps its highlighted rows')
assert.notEqual(key(patch('one')), key(patch('two')), 'two edits of one file')
const both = patch('one') + patch('one', 'b.ts')
assert.notEqual(key(both, 0), key(both, 1), 'two files of one patch')

// Stopping a turn is one quiet line, not a prompt and a diagnostic.
const row = (type: string, uuid: string, message: unknown) =>
  ({ type, uuid, session_id: 's', provider: 'claude', parent_tool_use_id: null, message }) as unknown as SessionMessage
const stopped = buildThreadedMessages([
  row('user', '1', { role: 'user', content: 'explain "[Request interrupted by user]"' }),
  row('user', '2', { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] }),
  row('system', '3', {
    type: 'system',
    subtype: 'result',
    result_subtype: 'error_during_execution',
    terminal_reason: 'aborted_tools',
    errors: ['[ede_diagnostic] result_type=user'],
  }),
  row('system', '4', { type: 'system', subtype: 'result', result_subtype: 'error_during_execution', terminal_reason: 'model_error' }),
])
assert.deepEqual(
  stopped.map((message) => [message.uuid, message.role]),
  [
    ['1', 'user'],
    ['2', 'system'],
    ['4', 'system'],
  ],
)
// The live stream says it the same way as the saved rows.
const ended = (terminal_reason: string) => ({ type: 'result', subtype: 'error_during_execution', uuid: 'r', session_id: 's', terminal_reason, errors: ['x'] })
assert.equal(normalizeClaudeStreamThreadedMessage(ended('aborted_streaming')), null)
assert.ok(normalizeClaudeStreamThreadedMessage(ended('model_error')))

// A thought sent without its text is not a card.
const cards = formatTranscriptCards(
  buildThreadedMessages([
    row('assistant', '1', { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'x' }] }),
    row('assistant', '2', { role: 'assistant', content: [{ type: 'thinking', thinking: 'Look first', signature: 'x' }] }),
    row('assistant', '3', { role: 'assistant', content: [{ type: 'text', text: 'Done' }] }),
  ]),
)
assert.deepEqual(
  visibleCardsForTranscriptView(cards, 'conversation').map((card) => card.key.slice(0, 1)),
  ['2', '3'],
)

console.log('patch files smoke passed')
