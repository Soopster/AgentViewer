import { getComposerHistoryIndex } from './composerHistoryIndex'
import {
  persistedTurnProgress,
  durableTailStart,
  seedAppendedMessages,
  sessionMessageSequenceFingerprint,
  summarizeDurableSessionMessages,
} from './messageFingerprint'
import { indexComposerMessages } from '../../lib/composerTranscript'
import assert from 'node:assert/strict'
import { buildThreadedMessages } from '../../lib/threading'
import { formatTranscriptCards, type TuiTranscriptCard } from '../format'
import { BUILTIN_VIEW_SPECS } from '../viewSpec'
import { buildInputPerfMessages } from './inputPerfFixture'
import { projectLiveSuffix, projectedPrefix, withLiveSuffix } from './app/liveProjection'
import { lightweightTranscriptRows, visibleCardsForTranscriptView } from './app/transcriptRows'
import { createLazyTranscriptIndexLookup, firstCardIndex, promptIndex, releaseTranscriptSearchCache, transcriptSearchMatches } from './app/transcriptIndex'
import { RowHeightIndex } from './rowHeightIndex'
import { scrollMarkerTargets } from './app/ScrollMarkers'
import { latestTaskStrip } from './app/todoStripModel'

const fixture = (size: number) => formatTranscriptCards(buildThreadedMessages(buildInputPerfMessages('realistic', size, 'test')))
const base = fixture(750)
const user = base.find((card) => card.role === 'user')!
const tool = base.find((card) => card.category === 'technical')!
const answer = base.find((card) => card.role === 'assistant' && card.category === 'conversation')!
assert.ok(user && tool && answer)
for (const project of [
  ...Object.values(BUILTIN_VIEW_SPECS).map((spec) => (cards: TuiTranscriptCard[]) => visibleCardsForTranscriptView(cards, spec)),
  lightweightTranscriptRows,
]) {
  const check = (count: number, tail: TuiTranscriptCard[]) => {
    const input = withLiveSuffix(base, count, tail)
    const rows = project(input)
    const expected = project(input.slice())
    assert.deepEqual(rows, expected)
    for (const query of ['s', 'session', 'missing-string', '', 's']) {
      assert.deepEqual(transcriptSearchMatches(rows, query), transcriptSearchMatches(expected, query))
    }
    assert.deepEqual(promptIndex(rows), promptIndex(expected))
    assert.deepEqual(latestTaskStrip(rows), latestTaskStrip(expected))
    const track = { lead: 2, cards: new RowHeightIndex(rows.length, (i) => (i % 7) + 1), trail: 1, top: 0, viewport: 32 }
    assert.deepEqual(scrollMarkerTargets(rows, track, 32), scrollMarkerTargets(expected, track, 32))
    const positions = createLazyTranscriptIndexLookup(rows)
    for (const key of [user.key, tool.key, answer.key, 'missing', 'live']) {
      assert.equal(
        firstCardIndex(rows, key),
        expected.findIndex((card) => card.key === key),
      )
      assert.equal(positions.get(key), createLazyTranscriptIndexLookup(expected).get(key))
    }
    return projectedPrefix(rows)
  }
  const first = check(base.length, [tool, answer, user])
  assert.ok(first)
  assert.equal(check(base.length, [tool, { ...answer, key: 'live' }, user]), first)
  check(base.length, [tool, { ...answer, lines: [] }, tool])
  check(100, [user, tool, ...base.slice(101)])
  check(90, [answer])
  check(2, [tool])
}

// Expiry drops lowercase strings. An unchanged query still has exact offsets.
let historyReads = 0
const searchHistory = Array.from({ length: 80 }, (_, i) => ({
  ...user,
  key: String(i),
  get searchHaystackLower() {
    historyReads++
    return i === 0 ? 'needle' : ''
  },
}))
const variant = {}
const revision = (text: string) =>
  projectLiveSuffix(withLiveSuffix(searchHistory, searchHistory.length, [{ ...answer, searchHaystackLower: text }]), variant, (part) => part)
const settledHits = transcriptSearchMatches(revision('waiting'), 'needle')
assert.deepEqual(settledHits, [0])
releaseTranscriptSearchCache()
historyReads = 0
assert.deepEqual(transcriptSearchMatches(revision('needle'), 'needle'), [0, searchHistory.length])
assert.equal(transcriptSearchMatches(revision('removed'), 'needle'), settledHits)
assert.deepEqual(settledHits, [0])
assert.equal(historyReads, 0)

const raw = buildInputPerfMessages('realistic', 220, 'stream-test').map((message, i) => (i % 7 === 0 ? { ...message, ephemeral: true } : message))
let previous = raw.slice(0, 50)
for (const end of [60, 68, 149, 159, raw.length]) {
  summarizeDurableSessionMessages(previous)
  sessionMessageSequenceFingerprint(previous)
  const next = raw.slice(0, end)
  seedAppendedMessages(previous, next, previous.length)
  assert.deepEqual(summarizeDurableSessionMessages(next), summarizeDurableSessionMessages(next.slice()))
  assert.equal(sessionMessageSequenceFingerprint(next), sessionMessageSequenceFingerprint(next.slice()))
  const durable = next.filter((row) => !row.ephemeral)
  const detail = { rawMessages: next, threadedMessages: buildThreadedMessages(next) }
  for (const baseline of [0, durable.length - 8, durable.length, durable.length + 1]) {
    const tail = durable.slice(baseline)
    const progress = persistedTurnProgress(next, baseline)
    const assistantStart = durable.length > baseline ? baseline : Math.max(0, baseline - 1)
    assert.equal(
      progress.assistant,
      durable.slice(assistantStart).some((row) => row.type === 'assistant'),
    )
    assert.equal(
      progress.user,
      tail.some((row) => row.type === 'user'),
    )
    assert.equal(progress.settled, progress.assistant || tail.length >= 2)
    assert.deepEqual(
      next.slice(durableTailStart(next, baseline)).filter((row) => !row.ephemeral),
      tail,
    )
    const recent = new Set(tail.filter((row) => row.type === 'user').map((row) => row.uuid))
    const indexed = getComposerHistoryIndex(detail, baseline)
    assert.deepEqual(indexed, indexComposerMessages(detail.threadedMessages, recent))
    assert.equal(indexed, getComposerHistoryIndex(detail, baseline))
  }
  previous = next
}
for (const next of [previous.slice(0, 10), [...previous.slice(0, 10), ...previous.slice(11), ...previous.slice(-2)]]) {
  seedAppendedMessages(previous, next, 10)
  assert.deepEqual(summarizeDurableSessionMessages(next), summarizeDurableSessionMessages(next.slice()))
  assert.equal(sessionMessageSequenceFingerprint(next), sessionMessageSequenceFingerprint(next.slice()))
}

const history = fixture(6000)
function measure(reuse: boolean) {
  const start = performance.now()
  let count = 0
  for (let i = 0; i < 80; i++) {
    const tail = [{ ...answer, key: 'live-' + i }]
    const rows = visibleCardsForTranscriptView(reuse ? withLiveSuffix(history, history.length, tail) : history.concat(tail), 'stream')
    count += firstCardIndex(rows, tail[0]!.key) + promptIndex(rows).offsets.length + (latestTaskStrip(rows)?.total ?? 0)
  }
  return { count, ms: Math.round(performance.now() - start) }
}
const full = measure(false)
const incremental = measure(true)
assert.equal(incremental.count, full.count)
console.log('Live projection parity passed', { full, incremental })
