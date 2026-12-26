import assert from 'node:assert/strict'
import { joinCompactions } from '../lib/claudeEarlierHistory'
import { compactionSummary, withEarlierHistory } from '../lib/earlierHistory'

const joined = joinCompactions([
  { uuid: 'b', subtype: 'compact_boundary', parentUuid: null, logicalParentUuid: 'a' },
  { uuid: 'c', subtype: 'compact_boundary', parentUuid: null },
])
assert.deepEqual([joined[0]!.parentUuid, joined[0]!.subtype], ['a', 'earlier_compaction'], 'a boundary rejoins its logical parent')
assert.equal(joined[1]!.subtype, 'compact_boundary', 'one that names none is left alone')

const user = (uuid: string, text: string, origin?: string) =>
  ({ type: 'user', uuid, message: { content: text }, ...(origin ? { origin: { kind: origin } } : {}) }) as any
const summary = 'This session is being continued from a previous conversation that ran out of context.'
assert.equal(compactionSummary([user('1', 'hello')]), undefined)
assert.equal(compactionSummary([user('s', summary, 'subagent:x')]), undefined, "a subagent's compaction is not the conversation's")
assert.equal(compactionSummary([user('2', summary)])?.uuid, '2')
assert.deepEqual(withEarlierHistory([user('1', 'a'), user('2', 'b')], [user('2', 'b'), user('3', 'c')]).map(m => m.uuid), ['1', '2', '3'])
console.log('Earlier history: compactions rejoin, the summary is found, nothing is shown twice')
