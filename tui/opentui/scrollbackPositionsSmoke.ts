import assert from 'node:assert/strict'
import { linkScrollbackPositions, scrollbackPositions, ScrollbackPositions } from './scrollbackPositions'
import { firstCardIndex, createLazyTranscriptIndexLookup } from './app/transcriptIndex'
import type { TuiTranscriptCard } from '../format'

const keys = Array.from({ length: 60_000 }, (_, i) => 'turn-' + i)
const directory = new ScrollbackPositions(keys)
assert.ok(directory.unique)
for (let i = 0; i < keys.length; i++) assert.equal(directory.first(keys[i]!), i)
assert.equal(directory.last('missing'), undefined)

const repeated = keys.map((key, i) => (i % 101 ? key : 'duplicate'))
const cards = repeated.map((key) => ({ key }) as TuiTranscriptCard)
linkScrollbackPositions(cards, repeated, 0, cards.slice(0, 120))
const next = cards.slice()
linkScrollbackPositions(next, repeated, 120, next.slice(120, 240))
assert.equal(scrollbackPositions(next), scrollbackPositions(cards))
assert.equal(scrollbackPositions(next)?.unique, false)
assert.equal(firstCardIndex(next, 'duplicate'), 0)
assert.equal(createLazyTranscriptIndexLookup(next).get('duplicate'), repeated.lastIndexOf('duplicate'))
assert.equal(firstCardIndex(next, 'missing'), -1)
const mismatch = cards.slice()
mismatch[0] = { key: 'changed' } as TuiTranscriptCard
linkScrollbackPositions(mismatch, repeated, 0, mismatch.slice(0, 1))
assert.equal(scrollbackPositions(mismatch), undefined)
assert.equal(firstCardIndex(mismatch, 'changed'), 0)

for (const count of [255, 256, 65535, 65536]) {
  const positions = new ScrollbackPositions(Array.from({ length: count }, (_, i) => String(i)))
  assert.equal(positions.last(String(count - 1)), count - 1, 'one-based offsets must not wrap to the empty slot')
}

const { indexScrollback, scrollbackCards, scrollbackSummary } = await import('./scrollbackDocument')
for (const times of [[undefined, 4000, 0, 3000], [0, 2 ** 32, undefined], [1.5, 3.75], [undefined]]) {
  const index = indexScrollback(times.length * 2, (row) => row.card)
  for (const [i, timestampMs] of times.entries()) {
    const card = {
      key: String(i),
      role: 'assistant',
      category: 'conversation',
      lines: [],
      timestampMs,
      expandedLines: new Array([255, 256, 65535, 65536][i]),
      markdownContent: 'x'.repeat(i * 25000),
    } as unknown as TuiTranscriptCard
    index.append([{ card }])
  }
  const projected = scrollbackCards(structuredClone(index.finish()), 0, [])
  for (const [i, row] of projected.entries()) {
    assert.equal(row.timestampMs, times[i])
    const summary = scrollbackSummary(row)!
    assert.equal(summary.latest, times[i])
    assert.equal(summary.lineCount, [255, 256, 65535, 65536][i])
    assert.equal(summary.chars, i * 25000)
  }
}
console.log('Scrollback directory passed for position widths, duplicate keys, timestamps and large counts')
