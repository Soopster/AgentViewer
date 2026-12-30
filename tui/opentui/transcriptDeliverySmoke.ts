import assert from 'node:assert/strict'
// @ts-ignore -- Bun's test helpers are available to standalone smoke scripts.
import { mock } from 'bun:test'
// @ts-ignore -- Bun-only heap diagnostics.
import { heapStats } from 'bun:jsc'
import { buildThreadedMessages, stripToolCallBlocks } from '../../lib/threading'
import type { SessionMessage } from '../../lib/types'
import { formatTranscriptCards } from '../format'
import { restoreDeliveredPrefix } from './transcriptDelivery'

const session = { provider: 'codex' as const, sessionId: 'delivery-smoke' }
const makeMessage = (i: number): SessionMessage => ({
  uuid: `delivery-${i}`,
  session_id: session.sessionId,
  type: i % 2 ? 'assistant' : 'user',
  parent_tool_use_id: null,
  message: { role: i % 2 ? 'assistant' : 'user', content: `Message ${i}: ${'representative content '.repeat(24)}` },
})
let raw = Array.from({ length: 10000 }, (_, i) => makeMessage(i))
const instanceSources = new Map<string, SessionMessage[]>()
let holdNextSource = false
/** The worker asks for a transcript's revision before it reads one. */
const sourceHeld = async () => {
  for (let i = 0; i < 50 && !sourceGate.release; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}
const sourceGate: { release?: () => void } = {}
mock.module('../../lib/tui/reads', () => ({
  readTuiSessionDetailSource: async (target: { providerInstanceId?: string }) => {
    const result = { info: null, rawMessages: structuredClone(instanceSources.get(target.providerInstanceId ?? '') ?? raw) }
    if (!holdNextSource) return result
    holdNextSource = false
    return new Promise<typeof result>((resolve) => {
      sourceGate.release = () => resolve(result)
    })
  },
  readTuiTranscriptRevision: async () => null,
  readTuiSessionInfo: async () => null,
  readTuiSessionMetadata: async () => ({}),
  readTuiSessions: async () => [],
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({}),
  readTuiSubagentSummaries: async () => [],
  readTuiSubagentMessages: async () => [],
  wantTuiEarlierHistory: () => {},
  hasUnloadedEarlierHistory: () => false,
  wantedTuiEarlierHistory: () => undefined,
}))

// Exercise the real worker handler and client together, including actual clone
// semantics, without provider SDKs or a user's session data.
type Wire = {
  id: number
  suffixOnly?: boolean
  rawMessages?: unknown[]
  threadedMessages?: unknown[]
  transcriptCards?: unknown[]
  previousDeliveryToken?: number
  previousFormatToken?: number
  densityCards?: unknown[]
  cardsPatch?: unknown[]
}
let latestWire: Wire = { id: 0 }
let stripRequestToken = false
let stripFormatToken = false
let deferResponses = false
const responses: MessageEvent[] = []
let receiver: ((event: MessageEvent) => void) | null = null
const scope = globalThis as unknown as { self: unknown }
const workerScope = {
  onmessage: null as ((event: MessageEvent) => Promise<void>) | null,
  postMessage(data: Wire) {
    latestWire = data
    const event = { data: structuredClone(data) } as MessageEvent
    if (deferResponses) responses.push(event)
    else receiver?.(event)
  },
}
scope.self = workerScope
await import('./threadingWorker')
let requestsPosted = 0
class LocalWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror = null
  postMessage(data: Wire) {
    requestsPosted += 1
    receiver = this.onmessage
    const request = structuredClone(data)
    if (stripRequestToken) delete request.previousDeliveryToken
    if (stripFormatToken) delete request.previousFormatToken
    void workerScope.onmessage!({ data: request } as MessageEvent)
  }
  unref() {}
  terminate() {}
}
Object.assign(globalThis, { Worker: LocalWorker })
const { retainTranscriptSession, readAndBuildTranscriptAsync, readTranscriptRange, formatTranscriptCardsAsync, getTranscriptCardsSync } =
  await import('./threadingWorkerClient')
const read = (density: 'balanced' | 'dense' = 'balanced', showToolCalls = true) => readAndBuildTranscriptAsync(session, density, showToolCalls)
// This fixture exceeds the warm cache budget. Match a visible reader so
// the idle and suffix checks have a live baseline on both sides.
const releaseReader = retainTranscriptSession(session)
const initial = await read()
assert.equal(latestWire.suffixOnly, false)
// The worker's copy is whole; this one has its older pages packed away, and is counted as what it is.
const workerBytes = (latestWire as { estimatedRetainedBytes?: number }).estimatedRetainedBytes!
assert.ok(
  initial.estimatedRetainedBytes! > 0 && initial.estimatedRetainedBytes! < workerBytes * 0.75,
  `the renderer counted ${initial.estimatedRetainedBytes} bytes for a paged transcript, the worker's own ${workerBytes}`,
)
assert.deepEqual(initial.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
const idle = await read()
assert.equal(idle.rawMessages, initial.rawMessages)
assert.equal(idle.transcriptCards, initial.transcriptCards)
raw = [...raw, makeMessage(raw.length)]
const appended = await read()
assert.equal(latestWire.suffixOnly, true)
assert.equal(latestWire.rawMessages?.length, 1)
assert.equal(appended.rawMessages[0], initial.rawMessages[0])
assert.equal(appended.transcriptCards[0], initial.transcriptCards[0])
assert.deepEqual(Array.from(appended.rawMessages), raw)
assert.deepEqual(appended.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
const suffixWire = latestWire
const fullWire = {
  ...suffixWire,
  suffixOnly: false,
  rawMessages: appended.rawMessages,
  threadedMessages: appended.threadedMessages,
  transcriptCards: appended.transcriptCards,
}
function cloneMedian(value: unknown): number {
  const times: number[] = []
  for (let i = 0; i < 15; i++) {
    const start = performance.now()
    structuredClone(value)
    if (i >= 3) times.push(performance.now() - start)
  }
  return times.sort((a, b) => a - b)[Math.floor(times.length / 2)]
}
function cloneHeapBytes(value: unknown): number {
  const bun = (globalThis as unknown as { Bun: { gc(sync: boolean): void } }).Bun
  bun.gc(true)
  const before = heapStats().heapSize
  const clone = structuredClone(value)
  bun.gc(true)
  const bytes = heapStats().heapSize - before
  // Keep the clone live through the second measurement.
  assert.ok(clone)
  return bytes
}
const transfer = {
  fullBytes: Buffer.byteLength(JSON.stringify(fullWire)),
  suffixBytes: Buffer.byteLength(JSON.stringify(suffixWire)),
  fullCloneHeapBytes: cloneHeapBytes(fullWire),
  suffixCloneHeapBytes: cloneHeapBytes(suffixWire),
  fullCloneMedianMs: cloneMedian(fullWire),
  suffixCloneMedianMs: cloneMedian(suffixWire),
}
assert.ok(transfer.suffixBytes < transfer.fullBytes / 100)
// Replacing the streaming tail must not resend the entire transcript.
raw = raw.slice()
raw[raw.length - 1] = { ...raw.at(-1)!, message: { role: 'user', content: 'updated tail' } }
const editedTail = await read()
assert.equal(latestWire.rawMessages?.length, 1)
assert.equal(latestWire.threadedMessages?.length, 1)
assert.equal(editedTail.threadedMessages[0], appended.threadedMessages[0])
assert.deepEqual(editedTail.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
raw = raw.slice(0, -5)
const truncated = await read()
assert.equal(latestWire.rawMessages?.length, 0)
assert.equal(latestWire.threadedMessages?.length, 0)
assert.deepEqual(Array.from(truncated.rawMessages), raw)
assert.deepEqual(truncated.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
raw = raw.map((msg, i) => (i === 12 ? { ...msg, message: { role: 'user' as const, content: 'mutated earlier message' } } : msg))
const mutated = await read()
assert.deepEqual(Array.from(mutated.rawMessages), raw)
assert.deepEqual(mutated.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
const dense = await read('dense')
assert.equal(latestWire.suffixOnly, false)
assert.deepEqual(dense.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw), 'dense'))
// Simulate a missing/stale request baseline while the client retains its old
// delivery: the worker must supply complete arrays, never an unusable suffix.
stripRequestToken = true
raw = [...raw, makeMessage(20000)]
const fallback = await read('dense')
assert.equal(latestWire.suffixOnly, false)
assert.deepEqual(Array.from(fallback.rawMessages), raw)
assert.deepEqual(fallback.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw), 'dense'))
stripRequestToken = false

// ── Overlapping reads for one session serialize ────────────────────────────
// The worker handles each message in its own async task, so two reads for one
// session interleaved there: the second carried a baseline the first had
// already superseded, and the worker answered it with the WHOLE transcript
// rather than a suffix — correct, and exactly the cost the deltas exist to
// avoid. They now queue per key, and the second captures its baseline when it
// is posted rather than when it was asked for.
raw = [...raw, makeMessage(20001)]
requestsPosted = 0
const overlapped = await Promise.all([read(), read()])
assert.equal(requestsPosted, 2, 'both reads are answered')
// The wire is the evidence, not the timing: this harness answers a read in a
// microtask, so by any observable delay the queue has already drained. What
// distinguishes serialized from interleaved is what the SECOND read shipped.
// Racing the first, it carried a baseline the worker had already superseded and
// came back with complete arrays; queued behind it, it captures the baseline the
// first established and finds nothing left to send.
assert.equal((latestWire as { unchanged?: boolean }).unchanged, true, 'a serialized second read captures a fresh baseline and ships nothing at all')
for (const result of overlapped) {
  assert.deepEqual(Array.from(result.rawMessages), raw)
  assert.deepEqual(result.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
}

// A third read arriving while one is in flight replaces the one already
// waiting: they ask the same question of the same session, so the queued read
// would re-derive an answer nobody is waiting for any more.
raw = [...raw, makeMessage(20002)]
requestsPosted = 0
const superseded = await Promise.all([read(), read(), read()])
assert.equal(requestsPosted, 2, 'three overlapping reads collapse to two: one in flight, one latest')
for (const result of superseded) {
  assert.deepEqual(Array.from(result.rawMessages), raw, 'a superseded caller still gets a correct transcript')
  assert.deepEqual(result.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
}
raw = []
const empty = await read()
assert.deepEqual(empty.rawMessages, [])
assert.deepEqual(empty.transcriptCards, [])
if (process.env.BRUMBY_TUI_PAGED_TRANSCRIPTS !== '0') {
  // Cross two paging thresholds one row at a time. Older pages survive,
  // and the next small append immediately resumes suffix-only delivery.
  raw = Array.from({ length: 511 }, (_, i) => makeMessage(i))
  await read()
  raw = [...raw, makeMessage(511)]
  const firstPage = await read()
  assert.ok(Object.getOwnPropertyDescriptor(firstPage.rawMessages, '0')?.get)
  raw = [...raw, makeMessage(512)]
  await read()
  assert.equal(latestWire.rawMessages?.length, 1)
  raw = Array.from({ length: 895 }, (_, i) => makeMessage(i))
  await read()
  raw = [...raw, makeMessage(895)]
  const secondPage = await read()
  assert.equal(latestWire.rawMessages?.length, 512)
  assert.equal(secondPage.rawMessages[0], firstPage.rawMessages[0])
  assert.ok(Object.getOwnPropertyDescriptor(secondPage.rawMessages, '600')?.get)
  assert.deepEqual(Array.from(secondPage.rawMessages), raw)
  assert.deepEqual(Array.from(secondPage.threadedMessages), buildThreadedMessages(raw))
  assert.deepEqual(secondPage.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
}
raw = [makeMessage(30000)]
const restarted = await read()
assert.deepEqual(Array.from(restarted.rawMessages), raw)
const toolStart = raw.length
raw = [
  ...raw,
  {
    ...makeMessage(30001),
    message: { role: 'assistant', content: [{ type: 'tool_use', id: 'late', name: 'Bash', input: { command: 'build' } }] },
  },
  {
    ...makeMessage(30002),
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'late', content: 'late output\n'.repeat(150) }] },
  },
]
const withTool = await read()
assert.equal(latestWire.suffixOnly, true)
assert.ok(Object.getOwnPropertyDescriptor(withTool.transcriptCards[toolStart]!, 'expandedLines')?.get)
assert.deepEqual(withTool.transcriptCards, formatTranscriptCards(buildThreadedMessages(raw)))
await read('balanced', false)
releaseReader()
assert.equal(latestWire.suffixOnly, false)

// Opening an adjacent pane may discard the worker baseline. The reader
// still owns the original cards and must see subsequent source changes.
const mainPane = { ...session, sessionId: 'grid-main' }
const closeMain = retainTranscriptSession(mainPane)
const gridRead = () => readAndBuildTranscriptAsync(mainPane, 'balanced', true)
raw = initial.rawMessages
const gridSnapshot = await gridRead()
raw = [makeMessage(1)]
await readTranscriptRange({ session: { ...session, sessionId: 'grid-other' }, revision: 1, generation: 0, density: 'balanced', showToolCalls: true, count: 8 })
raw = initial.rawMessages
assert.equal((await gridRead()).transcriptCards, gridSnapshot.transcriptCards)
assert.equal('rawMessages' in latestWire, false)
raw = [...raw, makeMessage(99998)]
assert.equal((await gridRead()).rawMessages.at(-1)?.uuid, 'delivery-99998')
closeMain()

// Force each small session out of the worker while its renderer lease
// remains open. Even a same-length edit away from the tail must invalidate.
const coldSessions = ['unchanged', 'edit', 'density', 'token', 'parser', 'pressure'].map((name) => ({ ...session, sessionId: 'cold-' + name }))
const releases = coldSessions.map((target) => retainTranscriptSession(target))
const poll = (index: number, density: 'balanced' | 'dense' = 'balanced') => readAndBuildTranscriptAsync(coldSessions[index]!, density, true)
raw = [makeMessage(1), makeMessage(2), makeMessage(3)]
const small = raw
const snapshots = []
for (let i = 0; i < 5; i++) snapshots.push(await poll(i))
raw = initial.rawMessages
const pressure = await poll(5)
raw = small
const restored = await poll(0)
assert.ok(restored.transcriptCards === snapshots[0]!.transcriptCards)
assert.equal('rawMessages' in latestWire, false, 'cold poll should not clone any transcript arrays')
raw = [...initial.rawMessages, makeMessage(99999)]
const live = await poll(5)
assert.equal(latestWire.suffixOnly, true, 'a cold poll must leave the live baseline in place')
assert.equal(latestWire.rawMessages?.length, 1)
assert.ok(live.rawMessages[0] === pressure.rawMessages[0])
raw = [small[0]!, { ...small[1]!, message: { role: 'user', content: 'changed middle' } }, small[2]!]
assert.deepEqual(Array.from((await poll(1)).rawMessages), raw)
assert.equal(latestWire.suffixOnly, false)
raw = small
assert.deepEqual((await poll(2, 'dense')).transcriptCards, formatTranscriptCards(buildThreadedMessages(raw), 'dense'))
assert.equal(latestWire.suffixOnly, false)
stripRequestToken = true
await poll(3)
stripRequestToken = false
assert.equal(latestWire.suffixOnly, false)
const { registerBlockParser } = await import('../../lib/blockRegistry')
const unregister = registerBlockParser({ id: 'cold-eviction-test', find: () => [] })
await poll(4)
unregister()
assert.equal(latestWire.suffixOnly, false)
for (const release of releases) release()

const old = [{ value: 1 }, { value: 2 }]
assert.equal(restoreDeliveredPrefix(old, [], 2, true), old)
assert.deepEqual(restoreDeliveredPrefix(old, [], 0, true), [])
assert.throws(() => restoreDeliveredPrefix(undefined, [], 1, true))

// Newest A is unchanged and reuses A's old delivery token. An older B source
// completes later; request ordering must remain independent from that token.
const raceSession = { provider: 'codex' as const, sessionId: 'detail-aba-order' }
raw = [makeMessage(40000), makeMessage(40001)]
const sourceA = [...raw]
await readAndBuildTranscriptAsync(raceSession, 'balanced', true)
raw = [makeMessage(50000)]
const sourceB = [...raw]
holdNextSource = true
const olderB = readAndBuildTranscriptAsync(raceSession, 'dense', true)
await sourceHeld()
assert.ok(sourceGate.release)
raw = sourceA
const newestA = await readAndBuildTranscriptAsync(raceSession, 'balanced', true)
assert.equal((latestWire as { unchanged?: boolean }).unchanged, true)
sourceGate.release!()
delete sourceGate.release
const resultB = await olderB
assert.deepEqual(Array.from(resultB.rawMessages), sourceB)
assert.deepEqual(resultB.transcriptCards, formatTranscriptCards(buildThreadedMessages(sourceB), 'dense'))
const retainedA = await readAndBuildTranscriptAsync(raceSession, 'balanced', true)
assert.deepEqual(Array.from(retainedA.rawMessages), sourceA)
assert.equal((latestWire as { unchanged?: boolean }).unchanged, true)
assert.equal(retainedA.transcriptCards, newestA.transcriptCards)

// Format overlays use alternate-density tokens for input and sparse preview
// output; unchanged expanded data retains identity across the clone boundary.
const formatSession = { provider: 'codex' as const, sessionId: 'format-density-delivery' }
const formatRaw = Array.from({ length: 30 }, (_, i) => makeMessage(i))
const formatThreaded = buildThreadedMessages(formatRaw)
const format = (threaded = [...formatThreaded], density: 'balanced' | 'dense' | 'comfortable' = 'balanced', showTools = true) =>
  formatTranscriptCardsAsync(formatSession, threaded, density, showTools)
const balancedCards = await format()
const denseCards = await format(undefined, 'dense')
assert.ok(latestWire.densityCards)
assert.deepEqual(denseCards, formatTranscriptCards(formatThreaded, 'dense'))
assert.equal(denseCards[0].expandedLines, balancedCards[0].expandedLines)
const comfortableCards = await format(undefined, 'comfortable')
assert.deepEqual(comfortableCards, formatTranscriptCards(formatThreaded, 'comfortable'))
assert.equal(comfortableCards[0].expandedLines, denseCards[0].expandedLines)
const firstEmpty = await format()
const nextEmpty = await format()
assert.equal(firstEmpty, nextEmpty)
assert.equal(latestWire.cardsPatch?.length, 0)
assert.deepEqual(await format(undefined, 'dense', false), formatTranscriptCards(stripToolCallBlocks(formatThreaded), 'dense'))
assert.deepEqual(await format(undefined, 'comfortable', false), formatTranscriptCards(stripToolCallBlocks(formatThreaded), 'comfortable'))

// A stale alternate token retries exactly once with full source.
const staleSession = { provider: 'codex' as const, sessionId: 'stale-density' }
await formatTranscriptCardsAsync(staleSession, formatThreaded, 'balanced', true)
stripFormatToken = true
requestsPosted = 0
const staleCards = await formatTranscriptCardsAsync(staleSession, [...formatThreaded], 'dense', true)
stripFormatToken = false
assert.equal(requestsPosted, 2)
assert.deepEqual(staleCards, formatTranscriptCards(formatThreaded, 'dense'))

// Evict just the worker's alternate baseline while client still owns it.
const evictedSession = { provider: 'codex' as const, sessionId: 'evicted-density' }
await formatTranscriptCardsAsync(evictedSession, formatThreaded, 'balanced', true)
for (let i = 0; i < 7; i++)
  await formatTranscriptCardsAsync({ provider: 'codex', sessionId: `density-evict-${i}` }, formatThreaded.slice(0, 2), 'balanced', true)
requestsPosted = 0
const recoveredCards = await formatTranscriptCardsAsync(evictedSession, [...formatThreaded], 'comfortable', true)
assert.equal(requestsPosted, 2)
assert.deepEqual(recoveredCards, formatTranscriptCards(formatThreaded, 'comfortable'))

// Different array keys run concurrently. Deliver newer format first and prove
// an old reply answers its own caller without overwriting newer sync cache.
const olderThreaded = [...formatThreaded]
const newerThreaded = buildThreadedMessages([...formatRaw, makeMessage(90001)])
deferResponses = true
const olderFormat = format(olderThreaded)
const newerFormat = format(newerThreaded)
// Handler formatting yields at its Mermaid preflight microtask.
for (let i = 0; i < 10; i++) await Promise.resolve()
assert.equal(responses.length, 2)
deferResponses = false
receiver!(responses.pop()!)
const newerResult = await newerFormat
receiver!(responses.pop()!)
const olderResult = await olderFormat
assert.deepEqual(olderResult, formatTranscriptCards(olderThreaded))
assert.deepEqual(newerResult, formatTranscriptCards(newerThreaded))
assert.equal(getTranscriptCardsSync(formatSession, newerThreaded, 'balanced', true), newerResult)
assert.equal(getTranscriptCardsSync(formatSession, olderThreaded, 'balanced', true), null)

// A late detail response likewise cannot replace fresher format cache content.
deferResponses = true
const lateDetail = read()
const freshFormat = formatTranscriptCardsAsync(session, newerThreaded, 'balanced', true)
for (let i = 0; i < 10; i++) await Promise.resolve()
assert.equal(responses.length, 2)
deferResponses = false
responses.sort((a, b) => b.data.id - a.data.id)
receiver!(responses.shift()!)
const freshCards = await freshFormat
receiver!(responses.shift()!)
await lateDetail
assert.equal(getTranscriptCardsSync(session, newerThreaded, 'balanced', true), freshCards)

const contextualSession = { provider: 'codex' as const, sessionId: 'density-context-refresh' }
const contextualRaw: SessionMessage[] = formatRaw.map((message, i) => ({ ...message, timestamp: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString() }))
contextualRaw.push(
  {
    ...makeMessage(70000),
    type: 'assistant',
    message: { role: 'assistant', content: [{ type: 'tool_use', id: 'context-task-list', name: 'TaskList', input: {} }] },
  },
  {
    ...makeMessage(70001),
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'context-task-list', content: '{"tasks":[{"id":"1","subject":"Check context","status":"in_progress"}]}' }],
    },
  },
)
await formatTranscriptCardsAsync(contextualSession, buildThreadedMessages(contextualRaw), 'balanced', true)
const updatedRaw: SessionMessage[] = contextualRaw.map((message, i) =>
  i === 1 ? { ...message, timestamp: new Date(Date.UTC(2026, 0, 1) + 4000).toISOString() } : message,
)
updatedRaw.push(
  {
    ...makeMessage(70002),
    type: 'assistant',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: 'context-task-update', name: 'TaskUpdate', input: { taskId: '1', activeForm: 'Checking new context' } }],
    },
  },
  {
    ...makeMessage(70003),
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'context-task-update', content: '{"success":true,"taskId":"1","updatedFields":["activeForm"]}' }],
    },
  },
)
const updatedThreaded = buildThreadedMessages(updatedRaw)
for (const showTools of [true, false])
  for (const density of ['dense', 'comfortable', 'balanced'] as const) {
    const cards = await formatTranscriptCardsAsync(contextualSession, [...updatedThreaded], density, showTools)
    assert.deepEqual(cards, formatTranscriptCards(showTools ? updatedThreaded : stripToolCallBlocks(updatedThreaded), density))
  }

// Sparse responses require the exact captured token and valid shared indices.
for (const corrupt of ['token', 'index'] as const) {
  const corruptSession = { provider: 'codex' as const, sessionId: `invalid-density-${corrupt}` }
  await formatTranscriptCardsAsync(corruptSession, formatThreaded, 'balanced', true)
  deferResponses = true
  const invalid = formatTranscriptCardsAsync(corruptSession, [...formatThreaded], 'dense', true)
  for (let i = 0; i < 10; i++) await Promise.resolve()
  assert.equal(responses.length, 1)
  const wire = responses.shift()!
  if (corrupt === 'token') wire.data.baseFormatToken = -1
  else wire.data.densityCards[0].sharedCardIndex = -1
  deferResponses = false
  receiver!(wire)
  await assert.rejects(invalid, /unknown density delta baseline/)
  // The worker advanced but the client rejected the response: retry the next
  // request from the old token, recover full input, and restore exact output.
  assert.deepEqual(await formatTranscriptCardsAsync(corruptSession, [...formatThreaded], 'dense', true), formatTranscriptCards(formatThreaded, 'dense'))
}
for (const instance of ['work', 'personal'])
  instanceSources.set(instance, [
    {
      ...makeMessage(0),
      provider: 'codex',
      providerInstanceId: instance,
      message: { role: 'user', content: `Only ${instance} owns this transcript` },
    },
  ])
const work = { ...session, providerInstanceId: 'work' }
const personal = { ...session, providerInstanceId: 'personal' }
const workDetail = await readAndBuildTranscriptAsync(work, 'balanced', true)
const personalDetail = await readAndBuildTranscriptAsync(personal, 'balanced', true)
assert.ok(JSON.stringify(workDetail.transcriptCards).includes('Only work owns'))
assert.ok(JSON.stringify(personalDetail.transcriptCards).includes('Only personal owns'))
assert.equal(workDetail.threadedMessages[0]?.providerInstanceId, 'work')
assert.equal(personalDetail.threadedMessages[0]?.providerInstanceId, 'personal')
assert.equal(getTranscriptCardsSync(work, workDetail.threadedMessages, 'balanced', true), workDetail.transcriptCards)
assert.equal(getTranscriptCardsSync(personal, personalDetail.threadedMessages, 'balanced', true), personalDetail.transcriptCards)
const workAgain = await readAndBuildTranscriptAsync(work, 'balanced', true)
assert.equal(workAgain.transcriptCards, workDetail.transcriptCards, 'sibling delivery must not replace the worker/client baseline')
console.log('Worker delivery instance isolation passed: equal session IDs and UUIDs retain separate source, threading and card baselines')
console.log(JSON.stringify({ benchmark: 'transcript-detail-delivery', messages: 10000, transfer, byteIdentical: true }))
