// Paired transport check with the same synthetic provider as pinnedTranscriptPerf.
import assert from 'node:assert/strict'
// @ts-ignore Bun-only standalone fixture
import { mock } from 'bun:test'
import { compactStableFingerprint } from '../../lib/compactFingerprint'
import { TranscriptPages, type PageQuery } from './transcriptPages'
import type { TuiTranscriptCard } from '../format'
import type { TranscriptRange } from './threadingWorkerClient'
mock.module('./workerUrl', () => ({
  tuiWorkerUrl: () => new URL('./pinnedTranscriptWorker.ts', import.meta.url).href,
}))
const { readTranscriptRange, readAndBuildTranscriptAsync } = await import('./threadingWorkerClient')
const timeout = setTimeout(() => { throw new Error('Page smoke timed out') }, 60000)
const query: PageQuery = {
  session: { provider: 'claude', sessionId: 'held-0' }, revision: 1, generation: 0,
  density: 'balanced', showToolCalls: true, count: 80,
}
if (process.env.PAGE_MODE === 'production') {
  const held: TranscriptRange[] = []
  const opens: number[] = []
  for (let i = 0; i < Number(process.env.TUI_MEMORY_SESSIONS ?? 10); i++) {
    const start = performance.now()
    held.push(await readTranscriptRange({ ...query, session: { ...query.session, sessionId: 'held-' + i } }))
    opens.push(performance.now() - start)
    console.log(JSON.stringify({ stage: 'open', sessions: held.length, rss: process.memoryUsage.rss() }))
  }
  await new Promise(resolve => setTimeout(resolve, 1500))
  console.log(JSON.stringify({ stage: 'idle', rss: process.memoryUsage.rss(), residentCards: held.reduce((sum, page) => sum + page.cards.length, 0),
    openMedianMs: opens.sort((a, b) => a - b)[Math.floor(opens.length / 2)] }))
} else {
  const { mergeSubagentCards } = await import('./app/subagentCards')
  const { groupStreamToolCards, isStreamGhostCard } = await import('./app/transcriptRows')
  const project = (cards: TuiTranscriptCard[]) =>
    groupStreamToolCards(mergeSubagentCards(cards.filter(card => card.category !== 'system'))).filter(card => !isStreamGhostCard(card))
  const compare = (cards: TuiTranscriptCard[]) => cards.map(card => [card.key, card.searchText, card.expandedLines, card.codeBlocks])
  for (const density of ['dense', 'balanced', 'comfortable'] as const) for (const showToolCalls of [true, false]) {
    const options = { ...query, density, showToolCalls }
    const [tail, duplicate] = await Promise.all([readTranscriptRange(options), readTranscriptRange(options)])
    assert.equal(tail, duplicate)
    assert.ok(tail.start > 0)
    const { transcriptCards } = await readAndBuildTranscriptAsync(query.session, density, showToolCalls)
    const expected = project(transcriptCards)
    assert.equal(tail.total, expected.length)
    const last = transcriptCards.at(-1)
    assert.equal(tail.version, compactStableFingerprint([transcriptCards.length, last?.key, last?.searchText, null]))
    const error = transcriptCards.findLast(card => card.lines.some(line => line.tone === 'result_error'))
    assert.equal(tail.errorVersion, error ? compactStableFingerprint([error.key, error.searchText]) : null)
    for (let skip = 0; skip < expected.length; skip += query.count) {
      const range = skip ? await readTranscriptRange({ ...options, skip }) : tail
      assert.deepEqual(compare(project(range.cards)), compare(expected.slice(range.start, expected.length - skip)))
    }
  }
  const cancelled = new AbortController()
  const shared = readTranscriptRange(query, cancelled.signal)
  const survivor = readTranscriptRange(query)
  cancelled.abort()
  await assert.rejects(shared, { name: 'AbortError' })
  assert.ok((await survivor).start > 0)
  const cache = new TranscriptPages(1)
  let builds = 0
  const empty = async () => { builds++; return [] }
  await cache.read('first', query, empty)
  await cache.read('first', query, empty)
  assert.equal(builds, 1)
  cache.clear()
  await cache.read('first', query, empty)
  assert.equal(builds, 2)
  const card = (key: string, category: TuiTranscriptCard['category']): TuiTranscriptCard => ({
    key, category, label: key, role: 'assistant', autoFold: false, compactSummary: key,
    lines: [{ text: key, tone: 'default' }], expandedLines: [{ text: key, tone: 'default' }],
    searchText: key, searchHaystackLower: key,
  })
  const fixture = [
    ...Array.from({ length: 64 }, () => card('same', 'conversation')),
    card('call', 'technical'), card('bookkeeping', 'system'), card('result', 'technical'),
    card('', 'conversation'), { ...card('one', 'conversation'), subagents: [] },
    { ...card('two', 'conversation'), subagents: [] }, card('end', 'conversation'),
  ]
  const build = async () => { builds++; return fixture.map(card => ({ card })) }
  const small = { ...query, count: 3 }
  for (let i = 0; i < 2; i++) {
    const direct = await cache.read('large', small, build)
    assert.equal(direct.start, 64)
    assert.deepEqual(compare(project(direct.rows.map(row => row.card))), compare(project(fixture).slice(-3)))
  }
  assert.equal(builds, 4, 'oversized projections must bypass the cache')
  const documents = new TranscriptPages()
  await documents.read('cached', small, build)
  const packed = await documents.read('cached', small, build)
  assert.deepEqual(compare(project(packed.rows.map(row => row.card))), compare(project(fixture).slice(-3)))
  assert.equal(builds, 5)
  documents.invalidate('claude:held-0')
  await documents.read('cached', small, build)
  assert.equal(builds, 6)
  await assert.rejects(documents.read('cancelled', small, build, cancelled.signal), { name: 'AbortError' })
  assert.equal(builds, 6)
  console.log('Transcript pages passed across all densities, tool visibility modes and ranges')
}
clearTimeout(timeout)
process.exit(0)
