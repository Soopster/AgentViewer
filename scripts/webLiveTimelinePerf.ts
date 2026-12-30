import assert from 'node:assert/strict'
import type { TimelineRow } from '../components/message-view/types'
import { createLiveTimelineMerge } from '../components/message-view/liveTimeline'
import { messageOwner } from '../lib/composerTranscript'
import { createHistoryPreview, historyTickIndices } from '../lib/streamHistoryMetadata'
import { messageToCopyText } from '../lib/threadedMessageText'

function row(index: number, instance = 'work'): TimelineRow {
  return {
    key: `persisted:${instance}:${index}`,
    showSession: true,
    message: {
      uuid: String(index),
      provider: 'codex',
      providerInstanceId: instance,
      sessionId: 'session',
      role: index % 2 ? 'assistant' : 'user',
      blocks: [{ type: 'text', text: `Turn ${index}` }],
    },
  }
}
function reasoning(index: number, text: string): TimelineRow {
  const entry = row(index)
  return { ...entry, key: `live:${index}`, message: { ...entry.message, blocks: [{ type: 'thinking', thinking: text, reasoning: {} }] } }
}

// Previous merge, including last-write-wins and duplicate persisted IDs.
function baseline(history: TimelineRow[], live: TimelineRow[]) {
  const key = (row: TimelineRow) => `${messageOwner(row.message)}\u0000${row.message.uuid}`
  const overrides = new Map(
    live
      .filter((row) =>
        row.message.blocks.some(
          (block) => (block.type === 'thinking' && block.reasoning) || (row.message.provider === 'codex' && block.type === 'tool_thread'),
        ),
      )
      .map((row) => [key(row), row]),
  )
  const replaced = new Set<string>()
  const rows = history.map((row) => {
    const id = key(row)
    const match = overrides.get(id)
    if (!match) return row
    replaced.add(id)
    return { ...row, message: match.message }
  })
  return [...rows, ...live.filter((row) => !replaced.has(key(row)))]
}

const history = [row(1), row(1, 'other'), row(2), { ...row(1), key: 'duplicate' }]
const merge = createLiveTimelineMerge(history)
const tool = row(2)
tool.message.blocks = [{ type: 'tool_thread', toolUse: { type: 'tool_use', name: 'Read', input: {}, id: 'read' }, result: null }]
for (const live of [
  [],
  [row(1)],
  [reasoning(1, 'first')],
  [reasoning(1, 'changed'), tool, row(4)],
  [reasoning(1, 'old'), reasoning(1, 'new')],
  [reasoning(5, 'unseen')],
  [tool],
  [],
]) {
  assert.deepEqual(merge(live), baseline(history, live))
}
assert.equal(merge([]), history)

for (const length of [0, 1, 118, 119, 120, 121, 2000, 10000]) {
  const rows = Array.from({ length }, (_, index) => row(index))
  const indices = historyTickIndices(rows)
  assert.ok(indices.length <= 118)
  assert.deepEqual(
    indices,
    [...new Set(indices)].sort((a, b) => a - b),
  )
  if (length) {
    assert.equal(indices[0], 0)
    assert.equal(indices.at(-1), length - 1)
  }
  let count = 0
  const preview = createHistoryPreview((message) => {
    count++
    return messageToCopyText(message)
  })
  for (const index of indices) assert.equal(preview(rows[index]!, index).title, `Turn ${index}`)
  assert.equal(count, Math.min(118, length))
}

const rows = Array.from({ length: 10_000 }, (_, index) => row(index))
const update = createLiveTimelineMerge(rows)
const frames = Array.from({ length: 45 }, (_, i) => [reasoning(9999, String(i))])
function medianMs(run: (live: TimelineRow[]) => TimelineRow[]) {
  return frames
    .map((live, index) => {
      const start = performance.now()
      const result = run(live)
      const duration = performance.now() - start
      assert.equal(result.length, rows.length)
      assert.equal(result[9999]!.message, frames[index]![0]!.message)
      return duration
    })
    .slice(5)
    .sort((a, b) => a - b)[20]
}
console.log({ workload: 'live reasoning replacement', rows: rows.length, beforeMs: medianMs((live) => baseline(rows, live)), afterMs: medianMs(update) })
