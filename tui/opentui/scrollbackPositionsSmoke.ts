import assert from 'node:assert/strict'
import { linkScrollbackPositions, scrollbackPositions, ScrollbackPositions } from './scrollbackPositions'
import { firstCardIndex, createLazyTranscriptIndexLookup } from './app/transcriptIndex'
import type { TuiTranscriptCard } from '../format'

const keys = Array.from({ length: 60_000 }, (_, i) => 'turn-' + i)
const directory = new ScrollbackPositions(keys)
assert.ok(directory.unique)
for (let i = 0; i < keys.length; i++) assert.equal(directory.first(keys[i]!), i)
assert.equal(directory.last('missing'), undefined)

const repeated = keys.map((key, i) => i % 101 ? key : 'duplicate')
const cards = repeated.map(key => ({ key } as TuiTranscriptCard))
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
console.log('Scrollback directory passed for shared positions, duplicate keys and mismatched pages')
