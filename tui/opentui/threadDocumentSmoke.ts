import assert from 'node:assert/strict'
import { indexComposerMessages, visibleComposerMessages } from '../../lib/composerTranscript'
import type { ThreadedMessage } from '../../lib/threading'
import { buildTaskActiveForms } from '../format'
import { getComposerHistoryIndex } from './composerHistoryIndex'
import { ThreadDocument, threadHeaders, threadDocumentMetrics, withThreadDocument } from './threadDocument'

const user: ThreadedMessage = {
  role: 'user',
  provider: 'codex',
  providerInstanceId: 'work',
  sessionId: 's',
  uuid: 'Aa',
  requestId: 'receipt',
  blocks: [{ type: 'text', text: 'hello' }],
}
const reasoning: ThreadedMessage = {
  ...user,
  role: 'assistant',
  uuid: 'thought',
  blocks: [{ type: 'thinking', thinking: 'saved', reasoning: { startedAt: 2 } }],
}
const task: ThreadedMessage = {
  ...reasoning,
  uuid: 'task',
  blocks: [
    { type: 'tool_thread', toolUse: { type: 'tool_use', name: 'task_update', id: '1', input: { taskId: '1', activeForm: 'first' } }, result: null },
    { type: 'tool_thread', toolUse: { type: 'tool_use', name: 'TaskUpdate', id: '2', input: { taskId: '1', activeForm: 'last' } }, result: null },
  ],
}
const rows = [user, reasoning, task]
let reads = 0
const page = {
  headers: threadHeaders(rows),
  read: () => {
    reads++
    return rows
  },
}
const part = { start: 0, count: rows.length, offset: 0, page }
const doc = ThreadDocument.build(rows, [part])
const detail = withThreadDocument({ rawMessages: [] }, doc)
const index = getComposerHistoryIndex(detail)
assert.equal(index, getComposerHistoryIndex(detail))
assert.deepEqual(buildTaskActiveForms(doc.taskRows()), buildTaskActiveForms(rows))
const missing = { ...user, uuid: 'new' }
assert.deepEqual(visibleComposerMessages([missing], index), [missing])
assert.equal(reads, 0)
const live = [
  user,
  { ...user, uuid: 'receipt' },
  { ...user, providerInstanceId: 'personal' },
  { ...user, uuid: 'BB' }, // deliberately collides with Aa
  reasoning,
  { ...reasoning, blocks: [{ ...reasoning.blocks[0], thinking: 'new' }] } as ThreadedMessage,
]
assert.deepEqual(visibleComposerMessages(live, index), visibleComposerMessages(live, indexComposerMessages(rows)))
assert.ok(reads > 0)
const previousReads = reads
visibleComposerMessages(live, index)
assert.equal(reads, previousReads)
const patch = ThreadDocument.build([missing], [], doc, 1, true)
assert.deepEqual(patch.taskRows(), [])
assert.deepEqual([...patch.matchingRows(new Set(['task', 'new', 'thought']))], [missing])
assert.equal(threadDocumentMetrics.compatibilityViews, 0)
const beforeView = reads
const view = patch.array()
assert.equal(view.at(-1), missing)
assert.equal(reads, beforeView, 'reading the tail opened a cold page')
assert.deepEqual(structuredClone(view), [user, missing])
const join = ThreadDocument.build(rows, [part], patch, 1)
assert.deepEqual(Array.from(join.array()), rows)
assert.deepEqual(join.taskRows(), doc.taskRows())
assert.equal(ThreadDocument.build([], [], join, 3, true), join)
console.log('Thread page edits, task order, identity collisions and live reconciliation passed')
