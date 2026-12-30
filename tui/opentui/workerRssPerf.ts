// Run with Bun. Rotate distinct sessions through the real format worker and
// release each lease after a collection, as happens during long-lived use.
import assert from 'node:assert/strict'
// @ts-expect-error Bun-only VM diagnostics
import { heapStats } from 'bun:jsc'
import { buildThreadedMessages } from '../../lib/threading'
import { buildInputPerfMessages } from './inputPerfFixture'
import { mainTranscriptBudget, TRANSCRIPT_CACHE_BYTES } from './sessionCacheBudget'
import { sessionIdentityKey } from './sessionIdentity'
import { formatTranscriptCardsAsync, getTranscriptCardsSync, retainTranscriptSession } from './threadingWorkerClient'

// Set TUI_MEMORY_FORCE_GC=0 to measure RSS under normal renderer GC timing.
const forceGc = process.env.TUI_MEMORY_FORCE_GC !== '0'
const count = Number(process.env.TUI_MEMORY_MESSAGES ?? 10000)
const sessions = Number(process.env.TUI_MEMORY_SESSIONS ?? 7)
assert.ok(Number.isSafeInteger(sessions) && sessions > 0 && Number.isSafeInteger(count) && count > 0)
const gc = () => (globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun.gc(true)
async function open(index: number) {
  const session = { provider: 'claude' as const, sessionId: 'rss-' + index }
  const release = retainTranscriptSession(session)
  const raw = buildInputPerfMessages('realistic', count, session.sessionId)
  const threaded = buildThreadedMessages(raw)
  const started = performance.now()
  const cards = await formatTranscriptCardsAsync(session, threaded, 'balanced', true)
  const ms = Math.round(performance.now() - started)
  await new Promise((resolve) => setTimeout(resolve, 300))
  if (forceGc) gc()
  console.log(JSON.stringify({ index, ms, forceGc, rss: process.memoryUsage.rss(), heap: heapStats().heapSize, cards: cards.length }))
  const lookup = () => getTranscriptCardsSync(session, threaded, 'balanced', true)
  assert.equal(lookup() === cards, true, 'visible session lost its formatted cards')
  const oversized = mainTranscriptBudget.bytes > TRANSCRIPT_CACHE_BYTES
  release()
  // Exercise the same callback even for small fixtures below the trim threshold.
  if (!oversized) mainTranscriptBudget.evictSession(sessionIdentityKey(session))
  assert.equal(lookup() === null, true, 'delivery cache outlived budget eviction after GC')
  if (index === sessions - 1 && oversized) {
    const unpinned = await formatTranscriptCardsAsync(session, threaded, 'balanced', true)
    assert.equal(unpinned.length, cards.length)
    assert.equal(lookup() === null, true, 'oversized background read was cached')
  }
}
for (let index = 0; index < sessions; index++) await open(index)
process.exit(0)
