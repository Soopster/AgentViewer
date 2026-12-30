// Deterministic helper timings and parity checks, separate from inputPerf's
// real-root frame measurements. Run with bun tui/opentui/readerWorkloadPerf.ts.
import assert from 'node:assert/strict'
import { buildThreadedMessages } from '../../lib/threading'
import { formatTranscriptCards } from '../format'
import { buildInputPerfMessages } from './inputPerfFixture'
import { groupStreamToolCards, historicalTurnSummaries } from './app/transcriptRows'
import { releaseTranscriptSearchCache, transcriptSearchMatches } from './app/transcriptIndex'
import { projectLiveSuffix, withLiveSuffix } from './app/liveProjection'
import { scrollMarkerTargets } from './app/ScrollMarkers'
import { toolOutputPreview } from './app/toolOutputPreview'
import { createTaskMessageMerge } from './app/slices/taskPanelMessages'
import { RowHeightIndex } from './rowHeightIndex'

const cards = formatTranscriptCards(buildThreadedMessages(buildInputPerfMessages('realistic', 10_000, 'reader-perf')))
const tools = cards.filter((card) => card.category === 'technical').slice(0, 3)
assert.equal(tools.length, 3)
const group = groupStreamToolCards(tools)[0]!
assert.equal(groupStreamToolCards([...tools])[0], group)
const changed = [...tools]
changed[1] = { ...tools[1]!, searchText: 'late tool result' }
const updated = groupStreamToolCards(changed)[0]!
assert.notEqual(updated, group)
assert.ok(updated.searchHaystackLower.includes('late tool result'))
assert.equal(groupStreamToolCards(tools.slice(0, 2))[0]!.label, '2 tool calls')

const queries = ['s', 'se', 'ses', 'sess', 'sessi', 'sessio', 'session', 'session!', 'session', 'edit', '', 'tool']
for (const query of queries) {
  const expected = query ? cards.flatMap((card, i) => (card.searchHaystackLower.includes(query) ? [i] : [])) : []
  assert.deepEqual(transcriptSearchMatches(cards, query), expected)
}
assert.deepEqual(transcriptSearchMatches(changed, 'unique tail'), [])
assert.deepEqual(transcriptSearchMatches([...changed, { ...tools[0]!, searchHaystackLower: 'unique tail' }], 'unique tail'), [3])

for (const clock of [true, false]) {
  const full = historicalTurnSummaries(cards, clock)
  assert.ok(full.size)
  for (let i = 0; i < cards.length; i += 23) {
    const end = Math.min(cards.length, i + 23)
    const expected = new Map(
      cards
        .slice(i, end)
        .filter((card) => full.has(card.key))
        .map((card) => [card.key, full.get(card.key)]),
    )
    assert.deepEqual(historicalTurnSummaries(cards, clock, 'auto', i, end), expected)
  }
}
const heights = new RowHeightIndex(cards.map((card) => card.lines.length + 3))
const track = { cards: heights, lead: 2, trail: 1, top: 0, viewport: 40 }
for (const rows of [2, 40, 120]) {
  const initial = scrollMarkerTargets(cards, track, rows)
  assert.ok(initial.size)
  const revision = heights.revision
  heights.update(0, heights.height(0))
  assert.equal(heights.revision, revision)
  heights.update(0, heights.height(0) + 4000)
  assert.equal(heights.revision, revision + 1)
  assert.deepEqual(scrollMarkerTargets(cards, track, rows), scrollMarkerTargets([...cards], track, rows))
}

function measure(name: string, operation: () => unknown) {
  const times: number[] = []
  for (let i = 0; i < 35; i++) {
    const start = performance.now()
    operation()
    if (i >= 5) times.push(performance.now() - start)
  }
  console.log(name, times.sort((a, b) => a - b)[15]!.toFixed(3), 'ms median')
}
measure('Group after append', () => groupStreamToolCards([...cards, cards[0]!]))
measure('Window summaries', () => historicalTurnSummaries(cards, false, 'auto', cards.length - 24, cards.length))
measure('Marker layout', () => scrollMarkerTargets(cards, track, 40))
measure('Search open after expiry', () => {
  releaseTranscriptSearchCache()
  transcriptSearchMatches([...cards], 's')
})
measure('Search typing', () => {
  for (const query of queries) transcriptSearchMatches(cards, query)
})

const variant = {}
const project = (part: typeof cards) => part
const history = cards.concat(cards.find((card) => card.role === 'user')!)
measure('Search across 20 live updates', () => {
  for (let i = 0; i < 20; i++) {
    const tail = { ...tools[0]!, searchHaystackLower: i % 2 ? 'session' : 'pending' }
    const rows = projectLiveSuffix(withLiveSuffix(history, history.length, [tail]), variant, project)
    transcriptSearchMatches(rows, 'session')
  }
})

const { promptNavigationState } = await import('./app/PromptNavigation')
const { resolveExpandedCardKeys } = await import('./app/transcriptRows')
const { computeComposerDraftShape, detectMentionAtCursor } = await import('./app/composerInput')
const { indexComposerMessages } = await import('../../lib/composerTranscript')
const messages = buildThreadedMessages(buildInputPerfMessages('realistic', 10_000, 'reader-perf'))
const empty = new Set<string>()
const defaults = resolveExpandedCardKeys(cards, 'conversation', true, empty, empty)
const opened = [...defaults][0]!
assert.ok(opened)
assert.ok(!resolveExpandedCardKeys(cards, 'conversation', true, empty, new Set([opened])).has(opened))
assert.ok(resolveExpandedCardKeys(cards, 'conversation', true, empty, empty).has(opened))
assert.equal(resolveExpandedCardKeys(cards, 'conversation', true, empty, empty, true).size, 0)
measure('100 cursor positions', () => {
  for (let i = 0; i < 100; i++) promptNavigationState(cards, cards[(i * 67) % cards.length]!.key, false)
})
measure('Default expansion revisit', () => resolveExpandedCardKeys(cards, 'conversation', true, empty, empty))
const merge = createTaskMessageMerge(messages)
const live = { ...messages[0]!, uuid: 'unique-live' }
for (const overlay of [[live], [messages[0]!], [{ ...messages[0]!, blocks: [] }], [live, live], []]) {
  const ids = new Set(overlay.map((message) => message.uuid))
  assert.deepEqual(merge(overlay), [...overlay, ...messages.filter((message) => !ids.has(message.uuid))])
}
assert.equal(merge([]), messages)
measure('Task overlay token update', () => merge([{ ...live }]))
measure('Send reconciliation index', () => indexComposerMessages(messages))
const draft = ('x'.repeat(120) + '\n').repeat(400)
const token = 'x'.repeat(48_000)
measure('100 multiline draft measurements', () => {
  for (let i = 0; i < 100; i++) computeComposerDraftShape(draft + i, 80, 120, null)
})
measure('100 long-token mention checks', () => {
  for (let i = 0; i < 100; i++) detectMentionAtCursor(token, token.length - i)
})

const outputCard = tools[0]!
const packed = [{ text: 'result\n'.repeat(50_000), tone: 'default' as const }]
const separate = Array.from({ length: 50_000 }, () => ({ text: 'result', tone: 'default' as const }))
assert.equal(toolOutputPreview(outputCard, packed)?.hidden, 49_995)
measure('50k tool lines in one block', () => toolOutputPreview(outputCard, packed))
measure('50k separate tool lines', () => toolOutputPreview(outputCard, separate))
