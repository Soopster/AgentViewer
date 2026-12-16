import assert from 'node:assert/strict'
import type { Session } from '../../lib/types'
import { getProviderCapabilities } from '../../lib/provider'
import { runRefreshSelectedSessionDetail, type RefreshSelectedSessionDetailContext } from './app/actions/sessionData'
import { sessionKey } from './app/sessionList'
import type { TuiSessionDetail } from '../../lib/tui/service'
import type { TuiTranscriptCard } from '../format'
import { attachedTranscriptCardsForVariant } from './sessionDetailWorkerClient'
import { shouldPrewarmTuiRuntime } from './sessionPrewarm'

assert.equal(shouldPrewarmTuiRuntime('claude', false, false), false)
assert.equal(shouldPrewarmTuiRuntime('claude', false, true), true)
assert.equal(shouldPrewarmTuiRuntime('claude', true, false), true)
// Codex's prewarm is what loads the send path; browsing must not.
assert.equal(shouldPrewarmTuiRuntime('codex', false, false), false)
assert.equal(shouldPrewarmTuiRuntime('codex', false, true), false)
assert.equal(shouldPrewarmTuiRuntime('codex', true, false), false)
assert.equal(shouldPrewarmTuiRuntime('pi', true, false), true)
// OpenCode's prewarm starts a whole server; browsing must not.
assert.equal(shouldPrewarmTuiRuntime('opencode', false, false), false)
assert.equal(shouldPrewarmTuiRuntime('opencode', false, true), true)
assert.equal(shouldPrewarmTuiRuntime('pi', false, false), false)
assert.equal(shouldPrewarmTuiRuntime('pi', false, true), true)

const cards = [{} as TuiTranscriptCard]
const detail = {
  info: null,
  rawMessages: [],
  threadedMessages: [],
  transcriptCards: cards,
  transcriptCardsDensity: 'comfortable',
  transcriptCardsShowToolCalls: true,
  contextUsage: null,
} satisfies TuiSessionDetail
assert.equal(attachedTranscriptCardsForVariant(detail, 'comfortable', true), cards)
assert.equal(attachedTranscriptCardsForVariant(detail, 'dense', true), null)
assert.equal(attachedTranscriptCardsForVariant(detail, 'comfortable', false), null)

// A slow disk/provider read must not hold a fresh tab hostage. Its eventual
// completion still warms the cache, without replacing the newer selection.
const cold: Session = { provider: 'codex', sessionId: 'cold', lastModified: 1 }
const warm = { provider: 'codex', sessionId: 'warm', lastModified: 2 } as const
const warmDetail = { ...detail, info: { ...warm, summary: 'Warm tab', capabilities: getProviderCapabilities('codex'), currentModel: 'model' } }
const cache = new Map<string, TuiSessionDetail>([[sessionKey(warm), warmDetail]])
const pending = Promise.withResolvers<TuiSessionDetail>()
const shown: unknown[] = []
const ref = <T,>(current: T) => ({ current })
const ctx = {
  sessionsByKeyRef: ref(new Map()), runningSessionsRef: ref([]), reattachedRunningKeyRef: ref(null),
  foregroundLoadInFlightRef: ref(false), pendingForegroundLoadRef: ref(null), detailRequestRef: ref(0),
  liveTranscriptBaselineRef: ref(new Map()), awaitingPersistedTurnRef: ref(false),
  sessionDetailMtimeRef: ref(new Map([[sessionKey(warm), 2]])), sessionDetailCacheRef: ref(cache),
  selectedSessionKeyRef: ref(sessionKey(cold)), openTabSessionsRef: ref([warm]),
  sessionContextUsageCacheRef: ref(new Map()), sessionMetadataFetchedAtRef: ref(new Map()),
  densityRef: ref('comfortable'), showToolCallsRef: ref(true), navDetailSetAtRef: ref(null),
  loader: { peek: () => null, hasCurrentParsers: () => true, read: () => pending.promise },
  setSessionDetail: (value: unknown) => shown.push(typeof value === 'function' ? value(shown.at(-1) ?? null) : value), setLoadingDetail: () => {}, setError: () => {},
  refreshSelectedSessionDetail: () => assert.fail('superseded open resumed'),
} as unknown as RefreshSelectedSessionDetailContext
const slow = runRefreshSelectedSessionDetail(ctx, cold)
ctx.selectedSessionKeyRef.current = sessionKey(warm)
await runRefreshSelectedSessionDetail(ctx, { ...warm, lastModified: 3 })
assert.equal(ctx.pendingForegroundLoadRef.current?.lastModified, 3, 'stale detail still queues')
await runRefreshSelectedSessionDetail(ctx, warm)
assert.deepEqual(shown, [warmDetail])
assert.equal(ctx.foregroundLoadInFlightRef.current, true)
pending.resolve(detail)
await slow
assert.equal(cache.get(sessionKey(cold)), detail)
assert.deepEqual(shown, [warmDetail])
assert.equal(ctx.foregroundLoadInFlightRef.current, false)

console.log('Session open policy smoke passed')
