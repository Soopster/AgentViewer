import assert from 'node:assert/strict'
import type { TuiTranscriptCard } from '../format'
import { linkScrollbackPositions } from './scrollbackPositions'
import { layoutTranscript, residentWindow, readerSlideDirection } from './transcriptLayout'

const keys = Array.from({ length: 1000 }, (_, i) => String(i))
function project(start: number, directory = keys) {
  const resident = { start, end: start + 20 }
  const cards: TuiTranscriptCard[] = directory.map((key, i) => ({
    key,
    role: 'assistant',
    label: '',
    category: 'technical',
    autoFold: false,
    compactSummary: '',
    lines: [],
    expandedLines: [],
    searchText: '',
    searchHaystackLower: '',
    markdownContent: i >= start && i < resident.end ? 'a'.repeat(250) : '',
  }))
  linkScrollbackPositions(cards, directory, start, cards.slice(start, resident.end))
  return { cards, resident }
}
let visits = 0
const options = {
  measuredHeights: new Map(),
  cardExpanded: () => {
    visits++
    return true
  },
  width: 90,
  gap: 1,
  expanded: new Set<string>(),
  policy: 'scrollback',
  opened: new Set<string>(),
  folded: new Set<string>(),
  previous: null,
}
const first = layoutTranscript({ ...options, ...project(100) })
assert.ok(first.page)
const original = first.rows.total
const next = { ...options, ...project(110), previous: first.page }
visits = 0
const moved = layoutTranscript(next)
assert.equal(visits, 30, 'only the union of the two pages needs estimates')
const fresh = layoutTranscript({ ...next, previous: null })
for (let i = 0; i <= keys.length; i++) assert.equal(moved.rows.offset(i), fresh.rows.offset(i))
moved.rows.update(110, 999)
assert.equal(first.rows.total, original, 'native measurement cannot change the prior snapshot')
for (const change of [
  { width: 50 },
  { gap: 0 },
  { policy: 'expanded' },
  { opened: new Set(['50']) },
  { folded: new Set(['70']) },
  project(110, keys.slice()),
]) {
  visits = 0
  layoutTranscript({ ...next, ...change })
  assert.equal(visits, keys.length, 'incompatible page must rebuild')
}
const duplicates = keys.slice()
duplicates[1] = duplicates[0]!
assert.equal(layoutTranscript({ ...next, ...project(110, duplicates) }).page, null)
const tail = residentWindow(first.rows, 80, 500, true, null, { start: 990, end: 1000 })
assert.deepEqual([tail.targetWindow.start, tail.targetWindow.end], [990, 1000])
assert.equal(tail.waitingForPage, false)
const jump = residentWindow(first.rows, 80, 500, false, 0, { start: 990, end: 1000 })
assert.equal(jump.waitingForPage, true)
assert.deepEqual([jump.targetWindow.start, jump.targetWindow.end], [990, 1000])
// A grid tile briefly had four scrollable rows with an eight-row edge.
// It requested 240 older cards while sitting at the bottom of a 48-card tail.
assert.equal(readerSlideDirection(0, 0, 0, 8, 80), 0)
for (let max = 1; max <= 24; max++) {
  for (const motion of [-1, 0, 1] as const) {
    assert.equal(readerSlideDirection(max, max, motion, 8, 80), 1)
    assert.equal(readerSlideDirection(0, max, motion, 8, 80), -1)
  }
}
assert.equal(readerSlideDirection(50, 300, 0, 8, 80), 0)
assert.equal(readerSlideDirection(50, 300, -1, 8, 80), -1)
assert.equal(readerSlideDirection(250, 300, 1, 8, 80), 1)
console.log('Transcript layout smoke passed')
