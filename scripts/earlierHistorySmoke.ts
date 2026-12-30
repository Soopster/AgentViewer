import assert from 'node:assert/strict'
import { compactionsBack, joinCompactions } from '../lib/claudeBulkReads'
import { compactionSummary, withEarlierHistory } from '../lib/earlierHistory'

const joined = joinCompactions([
  { uuid: 'b', subtype: 'compact_boundary', parentUuid: null, logicalParentUuid: 'a' },
  { uuid: 'c', subtype: 'compact_boundary', parentUuid: null },
])
assert.deepEqual([joined[0]!.parentUuid, joined[0]!.subtype], ['a', 'earlier_compaction'], 'a boundary rejoins its logical parent')
assert.equal(joined[1]!.subtype, 'compact_boundary', 'one that names none is left alone')

const long = [...'abc', 'B1', ...'def', 'B2', ...'ghi', 'B3', 'j'].map((uuid, index, all) => uuid[0] === 'B'
  ? { type: 'system', subtype: 'compact_boundary', uuid, parentUuid: null, logicalParentUuid: all[index - 1] }
  : { type: 'user', uuid, parentUuid: all[index - 1], toolUseResult: 'large' })
const from = (back: number) => {
  const kept = compactionsBack(back)
  long.forEach(kept.add)
  return { rows: kept.rows().map(entry => entry.uuid).join(' '), more: kept.more(), slim: kept.rows().every(entry => !('toolUseResult' in entry)) }
}
assert.deepEqual(from(1), { rows: 'B2 g h i B3 j', more: true, slim: true }, 'one press goes back one compaction')
assert.deepEqual(from(2), { rows: 'B1 d e f B2 g h i B3 j', more: true, slim: true })
assert.deepEqual(from(3), { rows: 'a b c B1 d e f B2 g h i B3 j', more: false, slim: true }, 'and in the end to the start')

const user = (uuid: string, text: string, origin?: string) =>
  ({ type: 'user', uuid, message: { content: text }, ...(origin ? { origin: { kind: origin } } : {}) }) as any
const summary = 'This session is being continued from a previous conversation that ran out of context.'
assert.equal(compactionSummary([user('1', 'hello')]), undefined)
assert.equal(compactionSummary([user('s', summary, 'subagent:x')]), undefined, "a subagent's compaction is not the conversation's")
assert.equal(compactionSummary([user('2', summary)])?.uuid, '2')
assert.deepEqual(withEarlierHistory([user('1', 'a'), user('2', 'b')], [user('2', 'b'), user('3', 'c')]).map(m => m.uuid), ['1', '2', '3'])
console.log('Earlier history: compactions rejoin, the summary is found, nothing is shown twice')
