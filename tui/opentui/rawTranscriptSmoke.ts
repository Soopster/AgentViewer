import assert from 'node:assert/strict'
import { estimateSessionCostUsd } from '../../lib/analytics'
import type { SessionMessage } from '../../lib/types'
import { durableCheckpoint, persistedTurnProgress } from './messageFingerprint'
import { RawDocument, rawDocument, rawDocumentMetrics, rawHeaders, withRawDocument, type RawPart } from './rawTranscript'
import { rewindCandidate } from './rewindTargets'

const make = (i: number): SessionMessage => ({
  uuid: String(i), session_id: 'target', parent_tool_use_id: null, ephemeral: i % 5 === 0,
  type: i % 3 ? 'assistant' : 'user',
  message: i % 3 ? {
    role: 'assistant', id: String(i >> 2), model: i % 2 ? 'sonnet' : undefined,
    usage: { input_tokens: i * 1000, output_tokens: i * 20 }, content: 'answer',
  } : { role: 'user', content: 'question ' + i },
})
let reads = 0
function page(rows: SessionMessage[], start: number): RawPart {
  return { start, count: rows.length, offset: 0, page: {
    headers: rawHeaders(rows), read: () => { reads++; return structuredClone(rows) },
  } }
}
const rows = Array.from({ length: 140 }, (_, i) => make(i))
const wire = new Array<SessionMessage>(128).concat(rows.slice(128))
const parts = [page(rows.slice(0, 64), 0), page(rows.slice(64, 128), 64)]
const base = RawDocument.build(wire, parts, undefined, 0, false, durableCheckpoint(rows))
const detail = withRawDocument({}, base)
assert.equal(rawDocument(detail), base)
assert.equal(base.belongsTo('target'), true)
assert.equal(base.belongsTo('wrong'), false)
assert.equal(base.at(139), rows[139])
assert.equal(base.at(140), undefined)
const next = [...rows, make(140), make(141), make(142)]
const appended = RawDocument.build(next.slice(140), [], base, 140, true)
for (const model of ['haiku', 'opus']) {
  assert.equal(estimateSessionCostUsd(appended.pricingRows(), model), estimateSessionCostUsd(next, model))
}
assert.deepEqual(appended.progress(base.checkpoint!.summary.count), persistedTurnProgress(next, base.checkpoint!.summary.count))
assert.deepEqual(appended.recentUserIds(base.checkpoint!.summary.count), new Set(['141']))
assert.equal(reads, 0)
assert.equal(rawDocumentMetrics.compatibilityViews, 0)
assert.equal(rewindCandidate(detail.rawMessages, 'missing'), undefined)
assert.equal(reads, 0)
assert.equal(rewindCandidate(detail.rawMessages, '6')?.text, 'question 6')
assert.equal(reads, 1)
const held = detail.rawMessages[6]
assert.equal(appended.array()[6], held)
assert.deepEqual(structuredClone(appended.array()), next)

// A middle edit can cut through both the reused page and the incoming one.
const changed = [...rows.slice(0, 33), ...rows.slice(50, 90)]
const incoming = new Array<SessionMessage>(changed.length)
const edited = RawDocument.build(incoming, [page(changed, 0)], base, 33, false, durableCheckpoint(changed))
assert.equal(edited.array()[6], held)
assert.deepEqual(structuredClone(edited.array()), changed)
assert.equal(estimateSessionCostUsd(edited.pricingRows()), estimateSessionCostUsd(changed))
assert.equal(rewindCandidate(edited.array(), '39'), undefined)
assert.equal(rewindCandidate(edited.array(), '51')?.text, 'question 51')
const mixed = [make(0), { ...make(1), session_id: 'other' }]
const mixedDoc = RawDocument.build(new Array(2), [page(mixed, 0)])
assert.equal(mixedDoc.belongsTo('target'), false)
assert.equal(RawDocument.build([], [], mixedDoc, 1, true).belongsTo('target'), true)
console.log('Raw transcript passed for indexed reads, append, ownership, pricing and partial-page edits')
