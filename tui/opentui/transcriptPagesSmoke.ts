// Paired transport check with the same synthetic provider as pinnedTranscriptPerf.
import assert from 'node:assert/strict'
// @ts-ignore Bun-only standalone fixture
import { mock } from 'bun:test'
import { compactStableFingerprint } from '../../lib/compactFingerprint'
import { TranscriptPageStore } from './transcriptPageStore'
import { TranscriptPages, type PageQuery } from './transcriptPages'
import { deferredToolSummary, type TuiTranscriptCard } from '../format'
import { scrollbackCards } from './scrollbackDocument'
import { turnDigest } from './app/turnDigest'
import { BUILTIN_VIEW_SPECS } from '../viewSpec'
import { packedLineCount } from './transcriptBodies'
import { latestTaskStrip } from './app/todoStripModel'
import { cardHasError, cardHasEdit } from './app/cardJumpPredicates'
import type { TranscriptRange } from './threadingWorkerClient'
mock.module('./workerUrl', () => ({
  tuiWorkerUrl: () => new URL('./pinnedTranscriptWorker.ts', import.meta.url).href,
}))
const { readTranscriptRange, readAndBuildTranscriptAsync } = await import('./threadingWorkerClient')
const timeout = setTimeout(() => {
  throw new Error('Page smoke timed out')
}, 60000)
const query = {
  session: { provider: 'claude', sessionId: 'held-0' },
  revision: 1,
  generation: 0,
  density: 'balanced',
  showToolCalls: true,
  count: 80,
} satisfies PageQuery
if (process.env.PAGE_MODE === 'production' || process.env.PAGE_MODE === 'display') {
  const held: TranscriptRange[] = []
  const opens: number[] = []
  for (let i = 0; i < Number(process.env.TUI_MEMORY_SESSIONS ?? 10); i++) {
    const start = performance.now()
    held.push(
      await readTranscriptRange({
        ...query,
        count: process.env.PAGE_MODE === 'display' ? 'all' : query.count,
        session: { ...query.session, sessionId: 'held-' + i },
      }),
    )
    opens.push(performance.now() - start)
    console.log(JSON.stringify({ stage: 'open', sessions: held.length, rss: process.memoryUsage.rss() }))
  }
  await new Promise((resolve) => setTimeout(resolve, 1500))
  console.log(
    JSON.stringify({
      stage: 'idle',
      rss: process.memoryUsage.rss(),
      residentCards: held.reduce((sum, page) => sum + page.cards.length, 0),
      openMedianMs: opens.sort((a, b) => a - b)[Math.floor(opens.length / 2)],
    }),
  )
} else {
  const { mergeSubagentCards } = await import('./app/subagentCards')
  const { groupStreamToolCards, isStreamGhostCard, visibleCardsForTranscriptView } = await import('./app/transcriptRows')
  const project = (cards: TuiTranscriptCard[]) =>
    groupStreamToolCards(mergeSubagentCards(cards.filter((card) => card.category !== 'system'))).filter((card) => !isStreamGhostCard(card))
  const compare = (cards: TuiTranscriptCard[]) => cards.map((card) => [card.key, card.searchText, card.expandedLines, card.codeBlocks])
  for (const density of ['dense', 'balanced', 'comfortable'] as const)
    for (const showToolCalls of [true, false]) {
      const options = { ...query, density, showToolCalls }
      const [tail, duplicate] = await Promise.all([readTranscriptRange(options), readTranscriptRange(options)])
      assert.equal(tail, duplicate)
      assert.ok(tail.start > 0)
      const { transcriptCards } = await readAndBuildTranscriptAsync(query.session, density, showToolCalls)
      const display = await readTranscriptRange({ ...options, count: 'all' })
      assert.equal(display.start, 0)
      assert.equal(display.total, transcriptCards.length)
      assert.equal(display.version, tail.version)
      assert.equal(display.errorVersion, tail.errorVersion)
      const cold = display.cards.filter((card) => packedLineCount(card) !== undefined)
      assert.ok(cold.length > 0)
      assert.ok(display.cards.slice(-80).every((card) => packedLineCount(card) === undefined))
      assert.deepEqual(latestTaskStrip(display.cards), latestTaskStrip(transcriptCards))
      assert.deepEqual(display.cards.map(cardHasError), transcriptCards.map(cardHasError))
      assert.deepEqual(display.cards.map(cardHasEdit), transcriptCards.map(cardHasEdit))
      assert.deepEqual(display.cards.map(deferredToolSummary), transcriptCards.map(deferredToolSummary))
      assert.ok(
        cold.every((card) => packedLineCount(card) !== undefined),
        'metadata scans decoded cold bodies',
      )
      assert.deepEqual(
        display.cards.map((card) => card.searchHaystackLower),
        transcriptCards.map((card) => card.searchHaystackLower),
      )
      assert.ok(
        cold.every((card) => packedLineCount(card) !== undefined),
        'search permanently opened a background body',
      )
      assert.deepEqual(compare(display.cards), compare(transcriptCards))
      assert.ok(
        cold.every((card) => packedLineCount(card) === undefined),
        'opened cards retained packed bytes',
      )
      const scrollback = { showThinking: density !== 'dense', showSubagents: showToolCalls }
      const ordinary = visibleCardsForTranscriptView(transcriptCards, { ...BUILTIN_VIEW_SPECS.scrollback, ...scrollback })
      const indexed = await readTranscriptRange({ ...options, scrollback })
      assert.ok(indexed.directory)
      assert.equal(indexed.total, ordinary.length)
      const projected = scrollbackCards(indexed.directory, indexed.start, groupStreamToolCards(indexed.cards))
      assert.deepEqual(
        projected.map((row) => row.key),
        ordinary.map((row) => row.key),
      )
      assert.deepEqual(projected.map(cardHasError), ordinary.map(cardHasError))
      assert.deepEqual(projected.map(cardHasEdit), ordinary.map(cardHasEdit))
      assert.deepEqual(indexed.directory.task, latestTaskStrip(ordinary))
      assert.deepEqual(turnDigest(projected, 0, projected.length, null), turnDigest(ordinary, 0, ordinary.length, null))
      for (const offset of [0, 63, Math.floor(ordinary.length / 2), ordinary.length]) {
        const range = await readTranscriptRange({ ...options, scrollback, offset, knownDirectory: indexed.directory.id })
        assert.equal(range.directoryId, indexed.directory.id)
        assert.equal(range.directory, undefined, 'a slide resent the navigation directory')
        assert.equal(range.start, Math.min(offset, Math.max(0, ordinary.length - options.count)))
        assert.deepEqual(compare(groupStreamToolCards(range.cards)), compare(ordinary.slice(range.start, range.start + options.count)))
      }
      const expected = project(transcriptCards)
      assert.equal(tail.total, expected.length)
      const last = transcriptCards.at(-1)
      assert.equal(tail.version, compactStableFingerprint([transcriptCards.length, last?.key, last?.searchText, null]))
      const error = transcriptCards.findLast((card) => card.lines.some((line) => line.tone === 'result_error'))
      assert.equal(tail.errorVersion, error ? compactStableFingerprint([error.key, error.searchText]) : null)
      for (let skip = 0; skip < expected.length; skip += query.count) {
        const range = skip ? await readTranscriptRange({ ...options, skip }) : tail
        assert.deepEqual(compare(project(range.cards)), compare(expected.slice(range.start, expected.length - skip)))
      }
    }
  const firstPane = new AbortController()
  const secondPane = new AbortController()
  const fullDisplay = { ...query, count: 'all' as const }
  const opened = await readTranscriptRange(fullDisplay, firstPane.signal)
  const sharedDisplay = await readTranscriptRange(fullDisplay, secondPane.signal)
  assert.equal(sharedDisplay, opened, 'a later pane should reuse the resident display')
  firstPane.abort()
  assert.equal(await readTranscriptRange(fullDisplay), opened)
  assert.notEqual(await readTranscriptRange({ ...fullDisplay, revision: 2 }), opened)
  assert.notEqual(await readTranscriptRange({ ...fullDisplay, session: { ...query.session, providerInstanceId: 'other' } }), opened)
  secondPane.abort()
  assert.notEqual(await readTranscriptRange(fullDisplay), opened, 'last release should drop the resident display')
  const cancelled = new AbortController()
  const shared = readTranscriptRange(query, cancelled.signal)
  const survivor = readTranscriptRange(query)
  cancelled.abort()
  await assert.rejects(shared, { name: 'AbortError' })
  assert.ok((await survivor).start > 0)
  const cache = new TranscriptPages(1)
  let builds = 0
  const empty = async () => {
    builds++
    return []
  }
  await cache.read('first', query, empty)
  await cache.read('first', query, empty)
  assert.equal(builds, 1)
  cache.clear()
  await cache.read('first', query, empty)
  assert.equal(builds, 2)
  const card = (key: string, category: TuiTranscriptCard['category']): TuiTranscriptCard => ({
    key,
    category,
    label: key,
    role: 'assistant',
    autoFold: false,
    compactSummary: key,
    lines: [{ text: key, tone: 'default' }],
    expandedLines: [{ text: key, tone: 'default' }],
    searchText: key,
    searchHaystackLower: key,
  })
  const fixture = [
    ...Array.from({ length: 64 }, () => card('same', 'conversation')),
    card('call', 'technical'),
    card('bookkeeping', 'system'),
    card('result', 'technical'),
    card('', 'conversation'),
    { ...card('one', 'conversation'), subagents: [] },
    { ...card('two', 'conversation'), subagents: [] },
    card('end', 'conversation'),
  ]
  const build = async () => {
    builds++
    return fixture.map((card) => ({ card }))
  }
  const small = { ...query, count: 3 }
  for (let i = 0; i < 2; i++) {
    const direct = await cache.read('large', small, build)
    assert.equal(direct.start, 64)
    assert.deepEqual(compare(project(direct.rows.map((row) => row.card))), compare(project(fixture).slice(-3)))
  }
  assert.equal(builds, 4, 'oversized projections must bypass the cache')
  const documents = new TranscriptPages()
  await documents.read('cached', small, build)
  const packed = await documents.read('cached', small, build)
  assert.deepEqual(compare(project(packed.rows.map((row) => row.card))), compare(project(fixture).slice(-3)))
  assert.equal(builds, 5)
  documents.invalidate('claude:held-0')
  await documents.read('cached', small, build)
  assert.equal(builds, 6)
  await assert.rejects(documents.read('cancelled', small, build, cancelled.signal), { name: 'AbortError' })
  assert.equal(builds, 6)
  const split = new TranscriptPages(1024 * 1024, 2048)
  const unique = Array.from({ length: 140 }, (_, i) => card('row-' + i + '-'.repeat(160), 'conversation'))
  let reads = 0
  const source = async () => {
    reads++
    return unique.map((card) => ({ card }))
  }
  for (const skip of [0, 1, 61, 70, 125, 140, 160]) {
    const page = await split.read('split', { ...small, skip, count: 21 }, source)
    assert.deepEqual(
      page.rows.map((row) => row.card),
      unique.slice(page.start, Math.max(0, unique.length - skip)),
    )
  }
  assert.equal(reads, 1, 'byte-split pages are reusable')
  unique[3] = card('x'.repeat(4096), 'technical')
  for (let i = 0; i < 2; i++) {
    const page = await split.read('oversize', { ...small, count: 140 }, source)
    assert.deepEqual(
      page.rows.map((row) => row.card),
      unique,
    )
  }
  assert.equal(reads, 3, 'one enormous group bypasses admission without losing data')
  const scrollback = { showThinking: false, showSubagents: false }
  // A one-shot source catches eager materialization and replay on a
  // failed write. The final short batch must still land in the tail.
  const streaming = new TranscriptPages()
  const write = TranscriptPageStore.prototype.write
  const release = TranscriptPageStore.prototype.release
  const inputCount = 155
  let produced = 0,
    released = 0,
    writes = 0
  const stream = async () => ({
    length: inputCount,
    *[Symbol.iterator]() {
      assert.equal(produced, 0, 'replayed the source')
      while (produced < inputCount) yield { card: card(String(produced++), 'conversation') }
    },
  })
  let firstWrite = 0
  try {
    TranscriptPageStore.prototype.write = function (doc, part, bytes) {
      if (++writes === 1) firstWrite = produced
      if (writes === 2) throw new Error('synthetic storage failure')
      write.call(this, doc, part, bytes)
    }
    TranscriptPageStore.prototype.release = function (doc) {
      released++
      release.call(this, doc)
    }
    const tail = await streaming.read('stream', { ...small, scrollback }, stream)
    assert.equal(firstWrite, 64, 'first batch must be persisted before formatting the rest')
    assert.equal(released, 1, 'failed writes must release the partial document')
    assert.equal(produced, inputCount)
    assert.deepEqual(
      tail.rows.map((row) => row.card.key),
      ['152', '153', '154'],
    )
    assert.equal(tail.directory?.entries.keys.length, inputCount)
  } finally {
    TranscriptPageStore.prototype.write = write
    TranscriptPageStore.prototype.release = release
  }
  produced = 0
  const retryPage = await streaming.read('stream', { ...small, scrollback, offset: 63 }, stream)
  assert.deepEqual(
    retryPage.rows.map((row) => row.card.key),
    ['63', '64', '65'],
  )
  const storedTail = await streaming.read('stream', { ...small, scrollback }, stream)
  assert.deepEqual(
    storedTail.rows.map((row) => row.card.key),
    ['152', '153', '154'],
  )
  streaming.clear()
  const adversarial = [
    { ...card('p1', 'conversation'), role: 'user' as const },
    card('call', 'technical'),
    card('', 'conversation'),
    card('bookkeeping', 'system'),
    { ...card('thought', 'technical'), thinkingTranscript: true },
    { ...card('agent', 'conversation'), subagentDepth: 1 },
    { ...card('result', 'technical'), lines: [{ text: 'failed', tone: 'result_error' as const }] },
    ...fixture.slice(-3),
  ]
  const snapshot = new TranscriptPages()
  const sourceRows = async () => adversarial.map((card) => ({ card }))
  const head = await snapshot.read('doc', { ...small, scrollback, count: 1, offset: 0 }, sourceRows)
  assert.ok(head.directory)
  const visible = visibleCardsForTranscriptView(adversarial, { ...BUILTIN_VIEW_SPECS.scrollback, ...scrollback })
  const compact = scrollbackCards(head.directory, head.start, groupStreamToolCards(head.rows.map((row) => row.card)))
  assert.deepEqual(
    compact.map((card) => card.key),
    visible.map((card) => card.key),
  )
  assert.deepEqual(turnDigest(compact, 0, compact.length, 0), turnDigest(visible, 0, visible.length, 0))
  const slide = { ...small, scrollback, count: 1, offset: 1, knownDirectory: head.directory.id }
  const middle = await snapshot.read('doc', slide, sourceRows)
  assert.deepEqual(
    middle.rows.map((row) => row.card.key),
    ['call', 'result'],
  )
  assert.equal(middle.directory, undefined)
  snapshot.invalidate('claude:held-0')
  const refreshed = await snapshot.read('doc', slide, sourceRows)
  assert.ok(refreshed.directory && refreshed.directory.id !== head.directory.id)
  await assert.rejects(snapshot.read('doc', { ...slide, offset: -1 }, sourceRows), RangeError)
  // Change the document while a provider read is outstanding. Neither
  // the old rows nor its snapshot token may enter the page store.
  await assert.rejects(
    snapshot.read('stale', slide, async () => {
      snapshot.invalidate('claude:held-0')
      return sourceRows()
    }),
    /Transcript changed/,
  )
  const retry = await snapshot.read('stale', slide, async () => [])
  assert.equal(retry.total, 0)
  snapshot.clear()
  console.log('Transcript pages passed across all densities, tool visibility modes and ranges')
}
clearTimeout(timeout)
process.exit(0)
