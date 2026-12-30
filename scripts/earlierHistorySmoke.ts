import assert from 'node:assert/strict'
import { joinCompactions, stretchBefore } from '../lib/claudeBulkReads'
import { compactionSummary, followCompaction, hasEarlier, learnHistory, moveHistory, withHistory, type HistoryView } from '../lib/earlierHistory'

const joined = joinCompactions([
  { uuid: 'b', subtype: 'compact_boundary', parentUuid: null, logicalParentUuid: 'a' },
  { uuid: 'c', subtype: 'compact_boundary', parentUuid: null },
])
assert.deepEqual([joined[0]!.parentUuid, joined[0]!.subtype], ['a', 'earlier_compaction'], 'a boundary rejoins its logical parent')
assert.equal(joined[1]!.subtype, 'compact_boundary', 'one that names none is left alone')

const long = [...'abc', 'B1', ...'def', 'B2', ...'ghi', 'B3', 'j'].map((uuid, index, all) =>
  uuid[0] === 'B'
    ? { type: 'system', subtype: 'compact_boundary', uuid, parentUuid: null, logicalParentUuid: all[index - 1] }
    : { type: 'user', uuid, parentUuid: all[index - 1], toolUseResult: 'large' },
)
const before = (cursor: string) => {
  const kept = stretchBefore(cursor)
  long.forEach(kept.add)
  const outside = kept.outside()
  assert(
    kept.rows().every((entry) => !('toolUseResult' in entry)),
    'what the SDK leaves out is not held',
  )
  return {
    rows: kept
      .rows()
      .map((entry) => entry.uuid)
      .filter((uuid) => !outside.has(uuid))
      .join(' '),
    before: kept.before(),
  }
}
assert.deepEqual(before('j'), { rows: 'B2 g h i', before: 'B2' }, 'the summary after a compaction asks for one stretch')
assert.deepEqual(before('B2'), { rows: 'B1 d e f', before: 'B1' })
assert.deepEqual(before('B1'), { rows: 'a b c', before: undefined }, 'and in the end the start')
assert.deepEqual(before('gone'), { rows: '', before: undefined }, 'a row that is not there answers with nothing')

const user = (uuid: string, text: string, origin?: string) =>
  ({ type: 'user', uuid, message: { content: text }, ...(origin ? { origin: { kind: origin } } : {}) }) as any
const summary = 'This session is being continued from a previous conversation that ran out of context.'
assert.equal(compactionSummary([user('1', 'hello')]), undefined)
assert.equal(compactionSummary([user('s', summary, 'subagent:x')]), undefined, "a subagent's compaction is not the conversation's")
assert.equal(compactionSummary([user('2', summary)])?.uuid, '2')

// Going back through five stretches shows three of them, and coming forward the same three the other way.
const CURSORS = ['s', 'B4', 'B3', 'B2', 'B1']
const read: string[] = []
const go = (view: HistoryView | undefined, direction: 'earlier' | 'later') => {
  const next = moveHistory(view, 's', direction)
  if (!next) return undefined
  const index = direction === 'later' ? next.from : next.to
  read.push(next.cursors[index]!)
  return learnHistory(next, index, CURSORS[index + 1])
}
let view = go(undefined, 'earlier')!
const ranges = [[view.from, view.to]]
for (let next = go(view, 'earlier'); next; next = go(view, 'earlier')) {
  view = next
  ranges.push([view.from, view.to])
}
assert.deepEqual(ranges, [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 3],
  [2, 4],
])
assert.equal(hasEarlier(view), false)
for (let next = go(view, 'later'); next; next = go(view, 'later')) {
  view = next
  ranges.push([view.from, view.to])
}
assert.deepEqual(ranges.slice(5), [
  [1, 3],
  [0, 2],
])
assert.deepEqual(read, [...CURSORS, 'B4', 's'], 'each step reads one stretch')
assert.equal(moveHistory(undefined, 's', 'later'), undefined)

const parts: Record<string, any[]> = { s: [user('4', 'd'), user('5', 'e')], B4: [user('3', 'c')], B3: [user('2', 'b')], B2: [user('1', 'a')] }
const newest = [user('5', 'e'), user('6', 'f')]
const shown = (view: HistoryView) => withHistory(view, (cursor) => parts[cursor], newest).map((message) => message.uuid)
assert.deepEqual(shown({ cursors: CURSORS, from: 0, to: 2 }), ['2', '3', '4', '5', '6'], 'oldest first, nothing twice')
assert.deepEqual(shown({ cursors: CURSORS, from: 1, to: 3 }), ['1', '2', '3', 'history_gap:s:1', '5', '6'], 'what was put away is said')
// Another compaction while reading back: the same stretches stay on screen.
const followed = followCompaction({ cursors: ['s', 'B4'], from: 0, to: 1 }, 's2')
assert.deepEqual(followed, { cursors: ['s2', 's', 'B4'], from: 1, to: 2 })
assert.deepEqual(followCompaction(followed, 's'), { cursors: ['s', 'B4'], from: 0, to: 1 }, 'and after a rewind to before it')
console.log('Earlier history: one stretch a step, a few held, nothing shown twice')
