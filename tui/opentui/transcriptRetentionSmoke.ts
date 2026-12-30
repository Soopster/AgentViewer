import assert from 'node:assert/strict'
import { buildThreadedMessages, computeTurnDurationsMs } from '../../lib/threading'
import { buildTranscriptTaskContext, formatTranscriptCard, formatTranscriptCards, withTranscriptCardPreview, type TuiTranscriptCard } from '../format'
import { buildInputPerfMessages } from './inputPerfFixture'
import { latestTaskStrip } from './app/todoStripModel'
import { releaseTranscriptSearchCache, transcriptSearchMatches } from './app/transcriptIndex'
import { visibleCardsForTranscriptView } from './app/transcriptRows'
import { streamToolCardMarker } from './app/transcriptStyle'
import type { AgentToolGroupCard } from './app/types'

const threaded = buildThreadedMessages(buildInputPerfMessages('realistic', 500, 'retention'))
const { activeForms, taskRegistry } = buildTranscriptTaskContext(threaded)
const durations = computeTurnDurationsMs(threaded)
const eager = threaded.map((message) => formatTranscriptCard(message, 'balanced', activeForms, taskRegistry, durations.get(message.uuid)))
const cards = formatTranscriptCards(threaded)
const isDeferred = (card: TuiTranscriptCard) => Boolean(Object.getOwnPropertyDescriptor(card, 'expandedLines')?.get)
const deferred = cards.filter(isDeferred)
assert.ok(deferred.length > 100)
assert.deepEqual(latestTaskStrip(cards), latestTaskStrip(eager))
assert.ok(deferred.every(isDeferred), 'task strip expanded tools')
for (const view of ['full', 'stream', 'agents', 'codex', 'claude-code', 'copilot'] as const) {
  const rows = visibleCardsForTranscriptView(cards, view)
  const reference = visibleCardsForTranscriptView(eager, view)
  assert.deepEqual(
    rows.map((row) => row.key),
    reference.map((row) => row.key),
  )
  assert.deepEqual(rows.map(streamToolCardMarker), reference.map(streamToolCardMarker))
  assert.ok(deferred.every(isDeferred), view + ' expanded tools during grouping')
  const expected = reference.map((row: AgentToolGroupCard) => {
    const members = row.agentToolCards
    if (!members) return row.searchHaystackLower
    return [...members.map((member) => member.label), ...members.map((member) => member.searchText)].join('\n').toLowerCase()
  })
  for (const query of ['tool', 'tool bash', 'session', 'anchor', 'no such result']) {
    assert.deepEqual(
      transcriptSearchMatches(rows, query),
      expected.flatMap((text, i) => (text.includes(query) ? [i] : [])),
    )
  }
  releaseTranscriptSearchCache()
  assert.ok(deferred.every(isDeferred), view + ' expanded tools during search')
  assert.ok(
    deferred.every((card) => Object.getOwnPropertyDescriptor(card, 'searchHaystackLower')?.get),
    'search pinned lowercase copies',
  )
}
for (const [index, card] of cards.entries()) {
  assert.equal(card.searchText, eager[index]!.searchText)
  assert.equal(card.searchHaystackLower, eager[index]!.searchHaystackLower)
  if (isDeferred(card)) assert.ok(isDeferred(withTranscriptCardPreview(card, card.lines, card.compactSummary)))
}
assert.ok(deferred.every(isDeferred))
assert.deepEqual(cards, eager)

// A fresh projection with the same immutable card should reuse its lowercase
// text until expiry. After expiry the card must remain searchable.
let reads = 0
const probe = {
  ...eager[0]!,
  get searchHaystackLower() {
    reads++
    return 'needle'
  },
}
assert.deepEqual(transcriptSearchMatches([probe], 'nee'), [0])
assert.deepEqual(transcriptSearchMatches([probe], 'needle'), [0])
assert.equal(reads, 1)
releaseTranscriptSearchCache()
assert.deepEqual(transcriptSearchMatches([probe], 'needle'), [0])
assert.equal(reads, 2)
releaseTranscriptSearchCache()
console.log('Transcript retention passed for', deferred.length, 'deferred tools')
