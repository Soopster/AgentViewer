import { buildDisplayRows, ensureAnsiForTranscript, ensureMermaidForTranscript } from './transcriptDisplay'
import type { HistoryDirection, HistoryView } from '../../lib/earlierHistory'
import { compileColdDisplay } from './transcriptCompilerClient'
import { TranscriptPages, type PageRange, type PageQuery } from './transcriptPages'
import { blockParsersVersion, patternBlockParser, registerBlockParser } from '../../lib/blockRegistry'
import { PROJECT_BLOCK } from '../../lib/projects/block'
import { SPEC_KIT_BLOCK } from '../../lib/specKit/block'
import { COMPOUND_BLOCK } from '../../lib/compound/block'
import { applyPluginSettings, type PluginSettings } from '../../lib/plugins/enablement'
import { installLocalPluginBlocks } from '../../lib/plugins/blockContributionsLocal'
import { localPluginDiscovery } from '../../lib/plugins/localPlugins'
import { sessionIdentityKey, sessionVariantKey, sessionVariantParts } from './sessionIdentity'
import { DiscardedTranscripts, SessionCacheBudget, TRANSCRIPT_CACHE_BYTES } from './sessionCacheBudget'
import { coldTranscriptFingerprint, matchesColdTranscript, packTranscriptSource, sourceDeliveryPrefix, type SourceDelivery } from './transcriptSourcePages'
import { TranscriptWorkerLeases } from './transcriptWorkerLeases'
import { workerTranscriptBytes } from './transcriptPayloadSize'
import {
  buildThreadedMessages,
  buildThreadedMessagesIncremental,
  computeTurnDurationsMs,
  stripToolCallBlocks,
  type IncrementalThreadingCache,
  type ThreadedMessage,
} from '../../lib/threading'
import {
  buildTranscriptTaskContext,
  formatTranscriptCard,
  reformatTranscriptCardDensity,
  retimeTranscriptCard,
  turnDurationLabel,
  type TuiTranscriptCard,
} from '../format'
import type { TuiDensity } from '../theme'
import type { MessageListParams, SessionMessageWindow } from '../../lib/adapters/types'
import type { StoredSubagent } from '../../lib/subagentActivity'
import { getViewWorkingSubagents, listViewSessionMessageWindow, readViewSessionInfo } from '../../lib/sessionReads'
import type { AgentProvider, ContextUsage, ProviderSelection, Session, SessionInfo, SessionMessage } from '../../lib/types'
// lib/tui/reads.ts, not lib/tui/service.ts: this Worker is a separate JS VM
// that only ever reads, and service.ts's graph reaches the whole send path —
// every provider client, harness and SDK — for ~72MB of footprint against
// ~16MB here. Keep this import off service.ts.
import {
  type HistoryValidation,
  readTuiComposerOptions,
  readTuiSessionDetailSource,
  readTuiSessionInfo,
  readTuiTranscriptRevision,
  moveTuiHistory,
  wantedTuiEarlierHistory,
  readTuiSessionMetadata,
  readTuiSessions,
  readTuiSlashCommands,
  readTuiSubagentSummaries,
  readTuiSubagentMessages,
} from '../../lib/tui/reads'
import { sameFingerprintedValue, sameSessionMessageContent, seedAppendedMessages, threadedMessageFingerprint } from './messageFingerprint'
import { startRawHeapSampler, reportWorkerHeap } from './workerHeapProbe'
import { disallowCodexModelResume } from '../../lib/codexThreads'
import { getSessionAdapter } from '../../lib/adapters/registry'
import { applyShellEditNote, type ShellEditNote } from '../../lib/claudeShellEditNotes'
import { getConfiguredProvider } from '../../lib/providerState'
import { isRemoteAttached } from '../../lib/tui/remote'
import { pickMessages } from '../../lib/plugins/planReview'
import { setPartsAside } from './deliveryFile'
import { IS_TRANSCRIPT_PROCESS } from './transcriptWorkerProcess'
import { discardPrepared, encodePrepared, hasPrepared, keepTailParts, loadPrepared, preparedDeliveries, preparedTail, storePrepared } from './preparedDelivery'
import { collectAfterLoading, createIdleCollector, releaseCompiledCode } from './isolateMemory'
import { installBulkReadHelper, prepareElsewhere } from './bulkReadClient'
import { WORTH_HANDING_OVER } from '../../lib/claudeBulkRunner'
import { forgetMappedMessages, keepMappedMessages } from '../../lib/mappedMessagesCache'
import { stopRecordingRawFrames } from '../../lib/rawFrames'
import { footprintReader, type ReadFootprint } from './footprint'
import { CROWDED_BYTES } from './memoryCeiling'

installBulkReadHelper()
stopRecordingRawFrames()
if (preparedDeliveries) keepMappedMessages(1)

// Reads the session from disk/SDK *inside the worker*, then threads + formats.
// Keeping the read here means the full transcript (and the read/normalize/sort
// CPU) never touches the main thread — only the finished payload crosses back.
type DetailRequest = {
  kind: 'detail'
  id: number
  session: Session
  density: TuiDensity
  showToolCalls: boolean
  separateTurnDurations?: boolean
  previousDeliveryToken?: number
}
/** `complete`: with its shell diffs, however long finding them takes. */
export type PrepareRequest = Omit<DetailRequest, 'kind' | 'id'> & { complete: boolean }
type FormatRequest = {
  kind: 'format'
  id: number
  session: Session
  threaded?: ThreadedMessage[]
  threadedPrefix?: number
  threadedDeleteCount?: number
  threadedPatch?: ThreadedMessage[]
  previousFormatToken?: number
  threadedBaseVariant?: string
  density: TuiDensity
  showToolCalls: boolean
  separateTurnDurations?: boolean
}
type SessionsRequest = {
  kind: 'sessions'
  id: number
  provider: ProviderSelection
  providerInstanceId?: string
  poll?: boolean
}
// A neighbour prefetch. Identical work to `detail` — read, thread, format —
// but the payload never crosses back: the caller only wants this worker's
// threading/card caches warm so the real open is cheap. Building and posting
// the response dominates a prefetch (~311ms of worker time for eight
// first-visit sessions, against ~47ms to warm the same eight), and this worker
// is serial — so a `detail` used as a prefetch spends that time holding the
// queue against the open the user is waiting on.
type WarmRequest = {
  kind: 'warm'
  id: number
  diskOnly?: boolean
  session: Session
  density: TuiDensity
  showToolCalls: boolean
  separateTurnDurations?: boolean
}
// A session's current model + context usage. This used to run in a Worker of
// its own, which bought isolation from a read that can block for over a second
// (the Agent SDK's getContextUsage) — but a Bun Worker is a whole JS VM, and
// that one re-imported this exact provider graph to return two scalars: ~95MB
// of RSS for a model badge. It lives here now because this worker already
// holds the graph. Serialization is not a concern the way it is for `warm`:
// the read is I/O-bound (it awaits a provider round-trip), so it yields the
// event loop immediately and interleaves with a detail read rather than
// queueing behind it.
type MetadataRequest = {
  kind: 'metadata'
  id: number
  session: Session
}
// Composer slash commands + options, for providers that warm no runtime on
// the main isolate (see readTuiComposerAffordancesAsync).
type AffordancesRequest = {
  kind: 'affordances'
  id: number
  session: Session
}
// A session's provider-recorded subagents, for the sidebar's nesting.
type WorkingSubagentsRequest = { kind: 'working-subagents'; id: number; session: Session }
type SubagentsRequest = {
  kind: 'subagents'
  id: number
  session: Session
}
type RetainRequest = { kind: 'retain'; id: number; session: Session; retain: boolean }
type SubagentTranscriptRequest = { kind: 'subagent-transcript'; id: number; session: Session; agentId: string; density: TuiDensity }
type EarlierRequest = { kind: 'earlier'; id: number; session: Session; direction: HistoryDirection }
type SessionWindowRequest = {
  kind: 'session-window'
  id: number
  sessionId: string
  params: MessageListParams
  provider: AgentProvider
  providerInstanceId?: string
}
type SessionInfoRequest = { kind: 'session-info'; id: number; sessionId: string; provider: AgentProvider; providerInstanceId?: string }
type WorkerRequest =
  | { kind: 'release-code' }
  | { kind: 'collect' }
  | { kind: 'cache-headroom'; bytes: number }
  | { kind: 'cancel-page'; id: number }
  | ({ kind: 'page'; id: number } & PageQuery)
  | EarlierRequest
  | { kind: 'plugin-settings'; settings: PluginSettings }
  | { kind: 'shell-edit'; note: ShellEditNote }
  | SubagentTranscriptRequest
  | RetainRequest
  | DetailRequest
  | FormatRequest
  | SessionsRequest
  | WarmRequest
  | MetadataRequest
  | AffordancesRequest
  | WorkingSubagentsRequest
  | SubagentsRequest
  | SessionWindowRequest
  | SessionInfoRequest

type WorkerResponse = (
  | { id: number; ok: true; page: PageRange }
  | (SourceDelivery & {
      id: number
      ok: true
      info: SessionInfo | null
      deliveryToken: number
      baseDeliveryToken?: number
      suffixOnly?: boolean
      // How many leading entries of each array are object-identical (in this
      // worker) to the previous detail response for the same session. postMessage
      // cloning destroys identity, so the client uses these counts to splice its
      // own previously-delivered objects back in — unchanged messages/cards keep
      // their main-thread identity and every WeakMap/memo cache downstream hits.
      sharedRaw?: number
      rawPrefix: number
      threadedPrefix: number
      cardsPrefix: number
      estimatedRetainedBytes?: number
      externalWriter?: boolean
      provisional?: boolean
      turnDurationLabels?: TurnDurationLabels
      turnDurationPatch?: TurnDurationPatch
    })
  | {
      id: number
      ok: true
      info: SessionInfo | null
      unchanged: true
      deliveryToken: number
      estimatedRetainedBytes?: number
      externalWriter?: boolean
      provisional?: boolean
    }
  | { id: number; ok: true; transcriptCards: TuiTranscriptCard[]; formatToken: number; turnDurationLabels?: TurnDurationLabels }
  | {
      id: number
      ok: true
      densityCards: (TuiTranscriptCard | { sharedCardIndex: number; lines: TuiTranscriptCard['lines']; compactSummary: string })[]
      formatToken: number
      baseFormatToken: number
      turnDurationLabels?: TurnDurationLabels
    }
  | {
      id: number
      ok: true
      cardsPatch: TuiTranscriptCard[]
      cardsPrefix: number
      cardsDeleteCount: number
      formatToken: number
      baseFormatToken: number
      turnDurationPatch?: TurnDurationPatch
    }
  | { id: number; ok: true; sessions: Session[] }
  | { id: number; ok: true; warmed: true }
  | { id: number; ok: true; metadata: { currentModel: string | null; contextUsage: ContextUsage | null } }
  | { id: number; ok: true; subagentCards: TuiTranscriptCard[] }
  | { id: number; ok: true; workingSubagents: StoredSubagent[] }
  | { id: number; ok: true; subagents: Awaited<ReturnType<typeof readTuiSubagentSummaries>> }
  | { id: number; ok: true; earlierCount: number; view: HistoryView | undefined }
  | { id: number; ok: true; sessionWindow: SessionMessageWindow }
  | { id: number; ok: true; sessionInfo: SessionInfo | null }
  | {
      id: number
      ok: true
      affordances: {
        commands: Awaited<ReturnType<typeof readTuiSlashCommands>>
        options: Awaited<ReturnType<typeof readTuiComposerOptions>>
      }
    }
  | { id: number; ok: false; error: string }
) & { estimatedRetainedBytes?: number }

declare const self: {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null
  postMessage: (message: WorkerResponse, transfer?: ArrayBuffer[]) => void
}

// Only the freshly compressed buffers belong exclusively to the delivery.
// Provider payloads and baseline arrays remain usable by incremental reads.
function sendSource(message: WorkerResponse & SourceDelivery, keep = false) {
  if (IS_TRANSCRIPT_PROCESS) return self.postMessage(setPartsAside(message) as WorkerResponse)
  const transfer = keep
    ? undefined
    : [...(message.sourcePages?.map((page) => page.bytes) ?? []), ...(message.images?.data ?? [])].map((bytes) => (bytes as Uint8Array).buffer as ArrayBuffer)
  self.postMessage(message, transfer)
}

// Each entry pins a full threaded transcript + per-message card cache; for the
// largest sessions that is multiple MB. The visible working set is the primary
// reader plus up to two split panes, *plus* the neighbourhood the `warm`
// requests prefetch (NEIGHBOR_PREFETCH_RADIUS on each side of the reader in
// App.tsx). Sized below that, a prefetch round evicts the very session the user
// is reading and the next poll rebuilds it from scratch — the cache thrashes
// itself and the prefetch becomes a pure cost.
// The worker threads transcripts, so it knows the mods' block patterns too.
installLocalPluginBlocks()
registerBlockParser(patternBlockParser('projects.context', PROJECT_BLOCK, 'projects')!)
registerBlockParser(patternBlockParser('spec-kit.context', SPEC_KIT_BLOCK, 'spec-kit')!)
registerBlockParser(patternBlockParser('compound-engineering.context', COMPOUND_BLOCK, 'compound-engineering')!)

const THREADING_CACHE_LIMIT = 6
const threadingCacheByKey = new Map<string, IncrementalThreadingCache>()
const sessionBudget = new SessionCacheBudget(TRANSCRIPT_CACHE_BYTES)
const leases = new TranscriptWorkerLeases(sessionBudget, trimSessionBudget)

// Arrays from the previous detail response per session, for the identity-prefix
// counts in WorkerResponse. These hold references into threadingCacheByKey /
// cardCacheByKey content, so the marginal memory is three array spines.
type LastSentDetail = {
  /** Sent without the diffs of its shell commands, which are still to be looked up. */
  provisional?: boolean
  /** What the provider called the transcript this was made from, and what it said of the model. */
  revision?: string | null
  currentModel?: string | null
  parserVersion: number
  validation?: HistoryValidation & { parserVersion: number }
  requestId: number
  raw: SessionMessage[]
  threaded: ThreadedMessage[]
  cards: TuiTranscriptCard[]
  cardsVariant: string
  deliveryToken: number
  estimatedRetainedBytes?: number
  turnDurationLabels?: TurnDurationLabels
}
const lastSentByKey = new Map<string, LastSentDetail>()

// With `separateTurnDurations` a card carries no durationLabel: a turn's elapsed
// time runs to its newest message, so on a card it changes every card of the
// streaming turn on every poll — 17 to 160 cards per appended message in real
// sessions — and each one reaches the reader as a new object. The labels travel
// beside the cards instead, keyed by card key, as a patch against the previous
// delivery so a poll ships the active turn's entries and not the transcript's.
type TurnDurationLabels = Record<string, string>
type TurnDurationPatch = Record<string, string | null>

function cardsVariantKey(density: TuiDensity, showToolCalls: boolean, separateTurnDurations: boolean | undefined): string {
  return `${density}|${showToolCalls ? 1 : 0}${separateTurnDurations ? '|d' : ''}`
}

function visibleMessages(threaded: ThreadedMessage[], showToolCalls: boolean): ThreadedMessage[] {
  return showToolCalls ? threaded : stripToolCallBlocks(threaded)
}

function turnDurationLabelsFor(threaded: ThreadedMessage[], showToolCalls: boolean): TurnDurationLabels {
  const labels: TurnDurationLabels = {}
  for (const [key, durationMs] of computeTurnDurationsMs(visibleMessages(threaded, showToolCalls))) {
    const label = turnDurationLabel(durationMs)
    if (label !== undefined) labels[key] = label
  }
  return labels
}

/** What turns `previous` into `next`; undefined when they already agree. */
function turnDurationPatch(next: TurnDurationLabels, previous: TurnDurationLabels | undefined): TurnDurationPatch | undefined {
  const patch: TurnDurationPatch = {}
  let changed = false
  for (const key in next) {
    if (previous?.[key] !== next[key]) {
      patch[key] = next[key]
      changed = true
    }
  }
  if (previous) {
    for (const key in previous) {
      if (!(key in next)) {
        patch[key] = null
        changed = true
      }
    }
  }
  return changed ? patch : undefined
}

function sharedIdentityPrefix<T>(next: readonly T[], prev: readonly T[]): number {
  const limit = Math.min(next.length, prev.length)
  let i = 0
  while (i < limit && next[i] === prev[i]) i++
  return i
}

function sharedIdentitySuffix<T>(next: readonly T[], prev: readonly T[], prefix: number): number {
  const limit = Math.min(next.length, prev.length) - prefix
  let i = 0
  while (i < limit && next[next.length - 1 - i] === prev[prev.length - 1 - i]) i++
  return i
}

// Per-session card cache keyed by message content fingerprint.
// Stable refs are returned across calls for the active density without keeping
// every previously-seen density resident for large transcripts.
type CachedCard = {
  card: TuiTranscriptCard
  density: TuiDensity
  durationMs?: number
}
type CardCache = Map<string, CachedCard>
const cardCacheByKey = new Map<string, CardCache>()

type LastFormatted = {
  threaded: ThreadedMessage[]
  cards: TuiTranscriptCard[]
  formatToken: number
  hasTaskList: boolean
  estimatedRetainedBytes?: number
  turnDurationLabels?: TurnDurationLabels
}
const lastFormattedByKey = new Map<string, LastFormatted>()

function touchLastFormatted(owner: string, key: string, value: LastFormatted): number | undefined {
  if ((lastFormattedByKey.get(key)?.formatToken ?? -1) > value.formatToken) return
  const previous = lastFormattedByKey.get(key)
  value.estimatedRetainedBytes =
    previous?.cards === value.cards && previous.threaded === value.threaded
      ? previous.estimatedRetainedBytes
      : workerTranscriptBytes(null, [], value.threaded, value.cards)
  if (lastFormattedByKey.has(key)) lastFormattedByKey.delete(key)
  lastFormattedByKey.set(key, value)
  sessionBudget.touch(owner, Math.max(lastSentByKey.get(owner)?.estimatedRetainedBytes ?? 0, value.estimatedRetainedBytes ?? 0))
  trimSessionBudget()
  while (lastFormattedByKey.size > THREADING_CACHE_LIMIT * 4) {
    const oldestKey = lastFormattedByKey.keys().next().value
    if (oldestKey === undefined) break
    lastFormattedByKey.delete(oldestKey)
  }
  // An oversized unpinned entry can already be gone. The client still
  // needs its full size to decide whether to cache the delivered cards.
  return value.estimatedRetainedBytes
}

/** Every cache here is keyed by session except this one, which is keyed by
 *  sessionVariantKey(sessionCacheKey, cardsVariant) — so evicting a session from the
 *  threading cache used to leave its formatted transcript behind. Each entry
 *  pins a full ThreadedMessage[] *and* a full card array, and the cap is four
 *  per session, so the worker could hold 24 whole transcripts while intending
 *  to hold 6. That gap was the bulk of this worker's resident memory. */
function dropLastFormattedForSession(sessionCacheKey: string): void {
  for (const key of lastFormattedByKey.keys()) {
    if (sessionVariantParts(key)[0] === sessionCacheKey) lastFormattedByKey.delete(key)
  }
}

function cacheKey(session: Session): string {
  return sessionIdentityKey(session)
}

// An open pane still owns the delivered arrays after a worker eviction.
// Keep just enough to validate that delivery on a subsequent idle poll.
// Never keep raw messages, cards or per-message fingerprints here.
type ColdDelivery = Pick<
  LastSentDetail,
  'provisional' | 'revision' | 'currentModel' | 'parserVersion' | 'validation' | 'deliveryToken' | 'requestId' | 'cardsVariant' | 'estimatedRetainedBytes'
> & {
  count: number
  fingerprint: string
}
const coldDeliveries = new Map<string, ColdDelivery>()
const UNREAD_COLD_DELIVERIES = 16
function rememberColdDelivery(key: string, delivery: ColdDelivery) {
  coldDeliveries.delete(key)
  coldDeliveries.set(key, delivery)
  // Answered before its pane retained it, or its pane never did.
  for (const other of coldDeliveries.keys()) {
    if (coldDeliveries.size <= UNREAD_COLD_DELIVERIES) break
    if (other !== key && !leases.hasReader(other)) coldDeliveries.delete(other)
  }
}

/** The sessions last opened from disk, for code that then asks for the end of the transcript. */
const openedPrepared = new Map<string, { session: Session; cardsVariant: string }>()
/** Opening a session is followed at once by a look at its end (plan review). Kept for that one question, which read the whole file again. */
const OPENED_TAIL = 200
let openedTail: { session: Session; revision: string; limit: number; window: SessionMessageWindow } | undefined
const opening = new Map<string, Promise<void>>()
function beginOpening(session: Session): () => void {
  const key = preparedWindowKey(session.sessionId, session.provider)
  const { promise, resolve } = Promise.withResolvers<void>()
  opening.set(key, promise)
  return () => {
    if (opening.get(key) === promise) opening.delete(key)
    resolve()
  }
}
const preparedWindowKey = (sessionId: string, provider: string | undefined) => `${provider ?? 'claude'}:${sessionId}`
async function readPreparedWindow({ sessionId, params, provider, providerInstanceId }: SessionWindowRequest): Promise<SessionMessageWindow | null> {
  if (!params.tail) return null
  // Asked while the session is still opening, it would read the same transcript beside it.
  await opening.get(preparedWindowKey(sessionId, provider))
  const opened = openedPrepared.get(preparedWindowKey(sessionId, provider))
  if (!opened || (providerInstanceId && opened.session.providerInstanceId && opened.session.providerInstanceId !== providerInstanceId)) return null
  const revision = await readTuiTranscriptRevision(opened.session)
  const tail = openedTail
  openedTail = undefined
  if (tail && tail.session === opened.session && tail.revision === revision && tail.limit >= params.limit) {
    const { offset, total, messages } = tail.window
    const skipped = Math.max(0, messages.length - params.limit)
    return { ...tail.window, offset: offset + skipped, total, messages: messages.slice(skipped) }
  }
  const prepared = revision && (await loadPrepared(opened.session, opened.cardsVariant, revision))
  return prepared ? preparedTail(prepared, params.limit) : null
}

/** Its shell diffs were looked up and there were none: the kept copy is complete after all. */
async function completePrepared(session: Session, cardsVariant: string, revision: string | null) {
  const prepared = preparedDeliveries && revision ? await loadPrepared(session, cardsVariant, revision) : null
  const bytes = prepared?.provisional && encodePrepared({ ...prepared, provisional: undefined })
  if (bytes) await storePrepared(session, cardsVariant, bytes)
}

/** The revision each kept copy was last seen at, so passing a session again does not open its file. */
const knownPrepared = new Map<string, string>()
function notePrepared(key: string, cardsVariant: string, revision: string) {
  const known = `${key}|${cardsVariant}|${blockParsersVersion()}`
  knownPrepared.delete(known)
  knownPrepared.set(known, revision)
  if (knownPrepared.size > 200) knownPrepared.delete(knownPrepared.keys().next().value!)
}

/**
 * Makes the kept copy of a session that may be opened next, so opening it is a file read. False when
 * none can be kept (a provider without revisions, a transcript still being written, or one this
 * worker already holds); the caller then warms the ordinary caches.
 */
async function prepareAhead({ session, density, showToolCalls, separateTurnDurations = false }: WarmRequest): Promise<boolean> {
  const key = cacheKey(session)
  if (!preparedDeliveries || lastSentByKey.has(key) || threadingCacheByKey.has(key)) return false
  const cardsVariant = cardsVariantKey(density, showToolCalls, separateTurnDurations)
  const revision = await readTuiTranscriptRevision(session)
  if (!revision) return false
  if (knownPrepared.get(`${key}|${cardsVariant}|${blockParsersVersion()}`) === revision) return true
  if (await hasPrepared(session, cardsVariant, revision)) {
    notePrepared(key, cardsVariant, revision)
    return true
  }
  const request = { session, density, showToolCalls, separateTurnDurations, complete: false }
  if (!(worthPreparingElsewhere(session, revision) && (await prepareElsewhere(request))) && !(await prepareTranscript(request, revision))) return false
  notePrepared(key, cardsVariant, revision)
  return true
}

/** Reads a transcript and keeps what a reader would be sent. In the helper process too (bulkReadProcess.ts). */
export async function prepareTranscript(
  { session, density, showToolCalls, separateTurnDurations = false, complete }: PrepareRequest,
  known?: string,
): Promise<boolean> {
  const key = cacheKey(session)
  const cardsVariant = cardsVariantKey(density, showToolCalls, separateTurnDurations)
  // Asked before the read, so that a write landing in between leaves a copy nobody asks for.
  const revision = known ?? (await readTuiTranscriptRevision(session))
  if (!revision) return false
  const { info, rawMessages, externalWriter, provisional } = await readTuiSessionDetailSource(session, complete ? undefined : { diffsMayFollow: true })
  if (externalWriter) return false
  localPluginDiscovery()
  const threaded = buildThreadedMessages(rawMessages)
  const cards = await formatCards(key, threaded, density, showToolCalls, true, separateTurnDurations)
  const bytes = encodePrepared({
    revision,
    provisional,
    currentModel: info?.currentModel ?? null,
    fingerprint: coldTranscriptFingerprint(rawMessages),
    turnDurationLabels: separateTurnDurations ? turnDurationLabelsFor(threaded, showToolCalls) : undefined,
    estimatedRetainedBytes: workerTranscriptBytes(info, rawMessages, threaded, cards),
    source: packTranscriptSource(rawMessages, threaded, cards, threaded, rawMessages),
  })
  if (!bytes) return false
  await storePrepared(session, cardsVariant, bytes)
  return true
}

function evictWorkerSession(key: string) {
  const delivery = lastSentByKey.get(key)
  const cached = threadingCacheByKey.get(key)
  if (delivery && cached && cached.threaded === delivery.threaded && leases.hasReader(key)) {
    rememberColdDelivery(key, {
      revision: delivery.revision,
      currentModel: delivery.currentModel,
      validation: delivery.validation,
      deliveryToken: delivery.deliveryToken,
      requestId: delivery.requestId,
      cardsVariant: delivery.cardsVariant,
      estimatedRetainedBytes: delivery.estimatedRetainedBytes,
      parserVersion: cached.parserVersion,
      count: delivery.raw.length,
      fingerprint: coldTranscriptFingerprint(delivery.raw),
    })
  }
  threadingCacheByKey.delete(key)
  cardCacheByKey.delete(key)
  lastSentByKey.delete(key)
  dropLastFormattedForSession(key)
}

let cacheHeadroom = TRANSCRIPT_CACHE_BYTES
let collectionPending = false
const discarded = new DiscardedTranscripts()
function trimSessionBudget() {
  const released = sessionBudget.trim(evictWorkerSession, cacheHeadroom)
  // Session switches can leave several discarded transcripts in the
  // worker heap before Bun collects. Wait until the reply and its local
  // references are gone. Keep ordinary trims and the renderer off this path.
  if (!discarded.add(released) || collectionPending) return
  collectionPending = true
  setImmediate(() => {
    collectionPending = false
    const bun = (globalThis as { Bun?: { gc(sync: boolean): void } }).Bun
    bun?.gc(true)
  })
}

function touchThreadingCache(key: string, cache: IncrementalThreadingCache): void {
  if (threadingCacheByKey.has(key)) threadingCacheByKey.delete(key)
  threadingCacheByKey.set(key, cache)
  while (threadingCacheByKey.size > THREADING_CACHE_LIMIT) {
    const oldestKey = [...threadingCacheByKey.keys()].find((key) => !sessionBudget.isPinned(key))
    if (oldestKey === undefined) break
    evictWorkerSession(oldestKey)
    sessionBudget.forget(oldestKey)
  }
}

// The worker owns the newly built array. Reuse only verified rows, never
// mutate adapter-owned source arrays. A late result or retraction may change
// threaded output well before the first changed raw row.
function reuseThreadedPrefix(next: ThreadedMessage[], previous: ThreadedMessage[]) {
  const limit = Math.min(next.length, previous.length)
  for (let i = 0; i < limit; i++) {
    if (!sameFingerprintedValue(next[i], previous[i])) break
    next[i] = previous[i]
  }
}

// Returns the threaded transcript plus the message array actually cached —
// content-identical to the input, but with previously-seen message objects
// swapped in for the unchanged prefix. Posting THAT array (rather than the
// fresh read) is what makes the worker-side identity-prefix counts meaningful.
function threadMessages(session: Session, messages: SessionMessage[]): { threaded: ThreadedMessage[]; messages: SessionMessage[] } {
  const key = cacheKey(session)
  const parserVersion = blockParsersVersion()
  const previous = threadingCacheByKey.get(key)
  const cached = previous?.parserVersion === parserVersion ? previous : undefined

  let cacheMessages = messages
  let threaded: ThreadedMessage[] | null = null
  if (cached) {
    const previous = cached.messages
    const limit = Math.min(messages.length, previous.length)
    // Resumed history already points at the previous immutable messages.
    // Align only the newly deserialized part of the delivery.
    const identical = sharedIdentityPrefix(messages, previous)
    let prefix = identical
    while (prefix < limit && sameSessionMessageContent(messages[prefix], previous[prefix])) prefix++
    if (prefix === previous.length && prefix === messages.length) {
      touchThreadingCache(key, cached)
      return { threaded: cached.threaded, messages: previous }
    }
    if (prefix > 0) {
      if (identical < prefix) {
        cacheMessages = messages.slice()
        for (let i = identical; i < prefix; i++) cacheMessages[i] = previous[i]!
      }
      if (prefix === previous.length) threaded = buildThreadedMessagesIncremental(cacheMessages, cached)
    }
  }

  const nextThreaded = threaded ?? buildThreadedMessages(cacheMessages)
  if (!threaded && cached) reuseThreadedPrefix(nextThreaded, cached.threaded)
  touchThreadingCache(key, { messages: cacheMessages, threaded: nextThreaded, parserVersion })
  return { threaded: nextThreaded, messages: cacheMessages }
}

function hasTaskListBlock(msg: ThreadedMessage): boolean {
  for (const b of msg.blocks) {
    if (b.type === 'tool_thread' && b.toolUse.name === 'TaskList') return true
  }
  return false
}

async function formatCards(
  sessionCacheKey: string,
  threaded: ThreadedMessage[],
  density: TuiDensity,
  showToolCalls: boolean,
  pruneCache = true,
  separateTurnDurations = false,
): Promise<TuiTranscriptCard[]> {
  await ensureMermaidForTranscript(threaded)
  await ensureAnsiForTranscript(threaded)
  const messages = visibleMessages(threaded, showToolCalls)
  let perSession = cardCacheByKey.get(sessionCacheKey)
  if (!perSession) {
    perSession = new Map()
  }
  // Format-only sessions (including live overlays) never touch the threading
  // LRU. Bound their caches here too, and retire delta baselines together so
  // they cannot keep an evicted transcript resident.
  cardCacheByKey.delete(sessionCacheKey)
  cardCacheByKey.set(sessionCacheKey, perSession)
  while (cardCacheByKey.size > THREADING_CACHE_LIMIT) {
    const oldestKey = [...cardCacheByKey.keys()].find((key) => !sessionBudget.isPinned(key))
    if (oldestKey === undefined) break
    evictWorkerSession(oldestKey)
    sessionBudget.forget(oldestKey)
  }
  const { activeForms, taskRegistry } = buildTranscriptTaskContext(messages)
  const durations = separateTurnDurations ? null : computeTurnDurationsMs(messages)

  const cards: TuiTranscriptCard[] = new Array(messages.length)
  const seenMessageKeys = new Set<string>()
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    const durationMs = durations?.get(msg.uuid)
    const messageKey = threadedMessageFingerprint(msg)
    seenMessageKeys.add(messageKey)
    // TaskList rendering depends on the session-wide activeForms map, which
    // can change as earlier TaskCreate/TaskUpdate calls arrive, so these are
    // always re-formatted. But when the output is unchanged, return the cached
    // OBJECT — an always-new TaskList card caps the identity prefix at the
    // first TaskList in the transcript and forfeits the downstream cache hits.
    if (hasTaskListBlock(msg)) {
      const fresh = formatTranscriptCard(msg, density, activeForms, taskRegistry, durationMs, true)
      const prevEntry = perSession.get(messageKey)
      if (prevEntry?.density === density && Object.is(prevEntry.durationMs, durationMs) && JSON.stringify(prevEntry.card) === JSON.stringify(fresh)) {
        cards[i] = prevEntry.card
        continue
      }
      perSession.set(messageKey, { card: fresh, durationMs, density })
      cards[i] = fresh
      continue
    }
    let entry = perSession.get(messageKey)
    if (!entry || entry.density !== density || !Object.is(entry.durationMs, durationMs)) {
      // The key is the message's content, so a cached entry differs from what
      // is wanted in at most its density and its turn's duration, and each has
      // a rewrite that leaves the rest of the card alone. The duration one is
      // the live-poll path: a turn's elapsed time runs to its newest message,
      // so every card of the streaming turn lands here on every poll.
      entry = {
        card: !entry
          ? formatTranscriptCard(msg, density, activeForms, taskRegistry, durationMs, true)
          : Object.is(entry.durationMs, durationMs)
            ? reformatTranscriptCardDensity(msg, density, entry.card, activeForms, taskRegistry)
            : entry.density === density
              ? retimeTranscriptCard(entry.card, durationMs)
              : formatTranscriptCard(msg, density, activeForms, taskRegistry, durationMs, true),
        durationMs,
        density,
      }
      perSession.set(messageKey, entry)
    }
    cards[i] = entry.card
  }

  // Prune entries that no longer exist in the active threaded set. The key
  // includes content, so in-place Codex item updates cannot reuse stale cards.
  // Bounded by message count and only runs in the worker thread.
  if (pruneCache && perSession.size > seenMessageKeys.size) {
    for (const messageKey of perSession.keys()) {
      if (!seenMessageKeys.has(messageKey)) perSession.delete(messageKey)
    }
  }

  return cards
}

function changedTurnRange(
  messages: ThreadedMessage[],
  changeStart: number,
  changedCount: number,
  includePreviousBoundary = false,
): { start: number; end: number } {
  if (messages.length === 0) return { start: 0, end: 0 }

  let anchor = Math.min(Math.max(changeStart, 0), messages.length - 1)
  if (includePreviousBoundary && anchor > 0 && messages[anchor]?.role === 'user') anchor -= 1

  let start = anchor
  while (start > 0 && messages[start]?.role !== 'user') start -= 1

  let end = Math.min(messages.length, Math.max(changeStart + changedCount, start + 1))
  while (end < messages.length && messages[end]?.role !== 'user') end += 1
  return { start, end }
}

function pruneCardCacheRange(sessionCacheKey: string, messages: ThreadedMessage[]): void {
  const perSession = cardCacheByKey.get(sessionCacheKey)
  if (!perSession) return
  for (const message of messages) perSession.delete(threadedMessageFingerprint(message))
}

// Density conversion shares all fields except the collapsed preview. Require
// reference/value equality for every remaining field before sending only that
// preview; TaskList/context and duration changes naturally fail this check.
function densityCardDelivery(
  card: TuiTranscriptCard,
  previous: TuiTranscriptCard | undefined,
  index: number,
): TuiTranscriptCard | { sharedCardIndex: number; lines: TuiTranscriptCard['lines']; compactSummary: string } {
  if (!previous || card.expandedLines !== previous.expandedLines) return card
  const keys = Object.keys(card) as (keyof TuiTranscriptCard)[]
  if (keys.length !== Object.keys(previous).length || keys.some((key) => key !== 'lines' && key !== 'compactSummary' && card[key] !== previous[key]))
    return card
  return { sharedCardIndex: index, lines: card.lines, compactSummary: card.compactSummary }
}

// A layout open queues several large builds. Wait for the burst to
// finish before asking Bun to return spare worker heap pages to the OS.
let pageShrink: ReturnType<typeof setTimeout> | undefined
function settlePageBuilds() {
  clearTimeout(pageShrink)
  pageShrink = setTimeout(() => {
    pageShrink = undefined
    if (pageJobs.size) return
    const bun = (globalThis as { Bun?: { shrink?: () => void } }).Bun
    bun?.shrink?.()
  }, 750)
  pageShrink.unref()
}

const pages = new TranscriptPages()
// Soon after the last answer: a read leaves the parsed transcript behind, which is most of this heap.
const collector = createIdleCollector(400, { laterMs: 3_000, soonBytes: 32 * 1024 * 1024 })
// A long session is first shown without the diffs of its shell commands, which take a second pass
// over it, and a poll brings them once it has been on screen a moment: one that is only passed on
// the way to another needs none, however often it is asked for meanwhile.
const DIFFS_FOLLOW_MS = 1_200
const lookedAt = new Map<string, number>()
function noteLook(key: string) {
  lookedAt.delete(key)
  lookedAt.set(key, performance.now())
  if (lookedAt.size > 100) lookedAt.delete(lookedAt.keys().next().value!)
}
function firstLook(key: string): boolean {
  if (!lookedAt.has(key)) noteLook(key)
  return performance.now() - lookedAt.get(key)! < DIFFS_FOLLOW_MS
}
const pageJobs = new Map<number, AbortController>()
let footprint: ReadFootprint | undefined
void footprintReader().then((read) => {
  footprint = read
})
function collectIfCrowded() {
  if ((footprint?.() ?? 0) >= CROWDED_BYTES) collector.now()
}

/** A Claude revision names the transcript's size first (claudeTranscriptToken). The other providers' reads need a server that this isolate already runs. */
const worthPreparingElsewhere = (session: Session, revision: string) =>
  (session.provider ?? 'claude') === 'claude' &&
  !isRemoteAttached() &&
  !wantedTuiEarlierHistory(session) &&
  Number(/^\["claude","(\d+):/.exec(revision)?.[1]) >= WORTH_HANDING_OVER

self.onmessage = async (event) => {
  const data = event.data
  if (data.kind === 'release-code') {
    if (preparedDeliveries) forgetMappedMessages()
    releaseCompiledCode()
    return
  }
  if (data.kind === 'collect') {
    collector.now()
    return
  }
  if (data.kind === 'cache-headroom') {
    cacheHeadroom = data.bytes
    trimSessionBudget()
    return
  }
  if (data.kind === 'plugin-settings') {
    pages.clear()
    applyPluginSettings(data.settings)
    return
  }
  if (data.kind === 'shell-edit') {
    applyShellEditNote(data.note)
    return
  }
  reportWorkerHeap('threading')
  let finish: ((changed?: boolean) => void) | undefined
  let changed = false
  const opened = data.kind === 'detail' ? beginOpening(data.session) : undefined
  // What a transcript leaves behind goes before the next one arrives, not on top of it.
  const large = data.kind === 'detail' || data.kind === 'warm' || data.kind === 'page'
  if (large) collectIfCrowded()
  try {
    if (data.kind === 'detail' || data.kind === 'format' || data.kind === 'warm') {
      const key = cacheKey(data.session)
      // A fingerprint-only poll needs no arrays. Don't displace a live
      // session's incremental baseline unless we actually have to rebuild.
      changed = data.kind !== 'detail'
      if (data.kind !== 'detail' || !coldDeliveries.has(key)) finish = leases.begin(key)
    }
    if (data.kind === 'cancel-page') {
      pageJobs.get(data.id)?.abort()
      return
    }
    if (data.kind === 'page') {
      const controller = new AbortController()
      pageJobs.set(data.id, controller)
      finish = () => {
        pageJobs.delete(data.id)
      }
      localPluginDiscovery()
      const key = JSON.stringify([cacheKey(data.session), data.revision, data.generation, blockParsersVersion(), data.density, data.showToolCalls])
      let rebuilt = false
      const page = await pages.read(
        key,
        data,
        async () => {
          rebuilt = true
          const compiled = await compileColdDisplay(data, controller.signal, wantedTuiEarlierHistory(data.session))
          if (compiled) return compiled
          leases.beforePageBuild(cacheKey(data.session))
          const { rawMessages } = await readTuiSessionDetailSource(data.session)
          controller.signal.throwIfAborted()
          return buildDisplayRows(rawMessages, data)
        },
        controller.signal,
      )
      self.postMessage({ id: data.id, ok: true, page })
      if (rebuilt && page.cardCount >= 1024) {
        // The paging path drops a full transient graph without a cache
        // eviction. Reclaim it before the next large document is built.
        const bun = (globalThis as { Bun?: { gc(sync: boolean): void } }).Bun
        bun?.gc(true)
        settlePageBuilds()
      }
      return
    }
    if (data.kind === 'retain') {
      const key = cacheKey(data.session)
      if (data.retain) leases.retain(key)
      else {
        leases.release(key)
        if (!leases.hasReader(key)) coldDeliveries.delete(key)
      }
      return
    }
    if (data.kind === 'sessions') {
      const sessions = await readTuiSessions(data.provider, data.providerInstanceId, data.poll)
      self.postMessage({ id: data.id, ok: true, sessions })
      return
    }
    if (data.kind === 'session-window') {
      const prepared = await readPreparedWindow(data)
      const sessionWindow = prepared
        ? { ...prepared, messages: pickMessages(prepared.messages, data.params.only) }
        : await listViewSessionMessageWindow(data.sessionId, data.params, data.provider, data.providerInstanceId)
      self.postMessage({ id: data.id, ok: true, sessionWindow })
      return
    }
    if (data.kind === 'session-info') {
      const sessionInfo = await readViewSessionInfo(data.sessionId, data.provider, data.providerInstanceId)
      self.postMessage({ id: data.id, ok: true, sessionInfo })
      return
    }
    if (data.kind === 'metadata') {
      const metadata = await readTuiSessionMetadata(data.session)
      self.postMessage({
        id: data.id,
        ok: true,
        metadata: { currentModel: metadata.currentModel, contextUsage: metadata.contextUsage },
      })
      return
    }
    if (data.kind === 'subagent-transcript') {
      const raw = await readTuiSubagentMessages(data.session, data.agentId)
      localPluginDiscovery()
      const threaded = buildThreadedMessages(raw)
      const subagentCards = threaded.map((message) => formatTranscriptCard(message, data.density))
      self.postMessage({ id: data.id, ok: true, subagentCards })
      return
    }
    if (data.kind === 'earlier') {
      pages.clear()
      const moved = await moveTuiHistory(data.session, data.direction)
      self.postMessage({ id: data.id, ok: true, earlierCount: moved?.earlierCount ?? 0, view: moved?.view })
      return
    }
    if (data.kind === 'working-subagents') {
      const { sessionId, provider, providerInstanceId } = data.session
      self.postMessage({ id: data.id, ok: true, workingSubagents: await getViewWorkingSubagents(sessionId, provider ?? 'claude', providerInstanceId) })
      return
    }
    if (data.kind === 'subagents') {
      const subagents = await readTuiSubagentSummaries(data.session.sessionId, data.session.provider, data.session.providerInstanceId)
      self.postMessage({ id: data.id, ok: true, subagents })
      return
    }
    if (data.kind === 'affordances') {
      const [commands, options] = await Promise.all([
        readTuiSlashCommands(data.session.sessionId, data.session.provider),
        readTuiComposerOptions(data.session.sessionId, data.session.provider),
      ])
      self.postMessage({ id: data.id, ok: true, affordances: { commands, options } })
      return
    }
    if (data.kind === 'warm') {
      if ((await prepareAhead(data)) || data.diskOnly) {
        self.postMessage({ id: data.id, ok: true, warmed: true })
        return
      }
      const { info: _info, rawMessages } = await readTuiSessionDetailSource(data.session, { diffsMayFollow: true })
      const { threaded, messages: aligned } = threadMessages(data.session, rawMessages)
      // Populates this worker's per-message card cache for the variant the
      // reader will ask for; the cards themselves stay here.
      const cards = await formatCards(cacheKey(data.session), threaded, data.density, data.showToolCalls, true, data.separateTurnDurations)
      sessionBudget.touch(cacheKey(data.session), workerTranscriptBytes(_info, aligned, threaded, cards))
      trimSessionBudget()
      self.postMessage({ id: data.id, ok: true, warmed: true })
      return
    }
    if (data.kind === 'format') {
      const sessionCacheKey = cacheKey(data.session)
      const separateTurnDurations = data.separateTurnDurations === true
      const cardsVariant = cardsVariantKey(data.density, data.showToolCalls, separateTurnDurations)
      const formatKey = sessionVariantKey(sessionCacheKey, cardsVariant)
      const prev = lastFormattedByKey.get(formatKey)
      const inputBaseline = data.threadedBaseVariant ? lastFormattedByKey.get(sessionVariantKey(sessionCacheKey, data.threadedBaseVariant)) : prev
      const canApplyPatch = Boolean(
        inputBaseline &&
        data.previousFormatToken === inputBaseline.formatToken &&
        Number.isInteger(data.threadedPrefix) &&
        Number.isInteger(data.threadedDeleteCount) &&
        (data.threadedPrefix ?? -1) >= 0 &&
        (data.threadedDeleteCount ?? -1) >= 0 &&
        (data.threadedPrefix ?? 0) + (data.threadedDeleteCount ?? 0) <= inputBaseline.threaded.length &&
        Array.isArray(data.threadedPatch),
      )
      const unchangedInput = canApplyPatch && data.threadedDeleteCount === 0 && data.threadedPatch?.length === 0
      const threaded =
        canApplyPatch && inputBaseline
          ? unchangedInput
            ? inputBaseline.threaded
            : inputBaseline.threaded
                .slice(0, data.threadedPrefix)
                .concat(data.threadedPatch ?? [], inputBaseline.threaded.slice((data.threadedPrefix ?? 0) + (data.threadedDeleteCount ?? 0)))
          : data.threaded
      if (!threaded) throw new Error('threading worker format delta baseline unavailable')
      const turnDurationLabels = separateTurnDurations ? turnDurationLabelsFor(threaded, data.showToolCalls) : undefined

      const patch = canApplyPatch && prev ? (data.threadedPatch ?? []) : null
      const sameVariantPatch = canApplyPatch && inputBaseline === prev
      if (sameVariantPatch && prev && unchangedInput) {
        const estimatedRetainedBytes = touchLastFormatted(sessionCacheKey, formatKey, { ...prev, formatToken: data.id })
        self.postMessage({
          id: data.id,
          ok: true,
          cardsPatch: [],
          cardsPrefix: prev.cards.length,
          cardsDeleteCount: 0,
          formatToken: data.id,
          estimatedRetainedBytes,
          baseFormatToken: prev.formatToken,
        })
        return
      }
      const patchHasTaskList = patch?.some(hasTaskListBlock) ?? false
      if (sameVariantPatch && prev && patch && data.showToolCalls && !prev.hasTaskList && !patchHasTaskList) {
        const threadedPrefix = data.threadedPrefix ?? 0
        const threadedDeleteCount = data.threadedDeleteCount ?? 0
        const nextRange = changedTurnRange(threaded, threadedPrefix, patch.length, threadedDeleteCount > 0)
        const previousRange = changedTurnRange(prev.threaded, threadedPrefix, threadedDeleteCount, patch.length > 0)
        const replaceStart = Math.min(nextRange.start, previousRange.start)
        const replaceEnd = Math.max(nextRange.end, replaceStart)
        const previousEnd = Math.max(previousRange.end, replaceStart)

        // The turn around an edit needs fresh timing, but its surviving
        // cards can be retimed cheaply or reused when labels travel apart.
        // Only the actual deletion loses its content-keyed cache entries.
        pruneCardCacheRange(sessionCacheKey, prev.threaded.slice(threadedPrefix, threadedPrefix + threadedDeleteCount))
        const replacementCards = await formatCards(
          sessionCacheKey,
          threaded.slice(replaceStart, replaceEnd),
          data.density,
          data.showToolCalls,
          false,
          separateTurnDurations,
        )
        const transcriptCards = prev.cards.slice(0, replaceStart).concat(replacementCards, prev.cards.slice(previousEnd))
        const estimatedRetainedBytes = touchLastFormatted(sessionCacheKey, formatKey, {
          threaded,
          cards: transcriptCards,
          formatToken: data.id,
          hasTaskList: false,
          turnDurationLabels,
        })
        const cardsPrefix = sharedIdentityPrefix(transcriptCards, prev.cards)
        const cardsSuffix = sharedIdentitySuffix(transcriptCards, prev.cards, cardsPrefix)
        self.postMessage({
          id: data.id,
          ok: true,
          cardsPatch: transcriptCards.slice(cardsPrefix, transcriptCards.length - cardsSuffix),
          cardsPrefix,
          cardsDeleteCount: prev.cards.length - cardsPrefix - cardsSuffix,
          formatToken: data.id,
          estimatedRetainedBytes,
          baseFormatToken: prev.formatToken,
          turnDurationPatch: turnDurationLabels && turnDurationPatch(turnDurationLabels, prev.turnDurationLabels),
        })
        return
      }

      const transcriptCards = await formatCards(sessionCacheKey, threaded, data.density, data.showToolCalls, true, separateTurnDurations)
      const estimatedRetainedBytes = touchLastFormatted(sessionCacheKey, formatKey, {
        threaded,
        cards: transcriptCards,
        formatToken: data.id,
        hasTaskList: threaded.some(hasTaskListBlock),
        turnDurationLabels,
      })
      if (sameVariantPatch && prev) {
        const cardsPrefix = sharedIdentityPrefix(transcriptCards, prev.cards)
        const cardsSuffix = sharedIdentitySuffix(transcriptCards, prev.cards, cardsPrefix)
        self.postMessage({
          id: data.id,
          ok: true,
          cardsPatch: transcriptCards.slice(cardsPrefix, transcriptCards.length - cardsSuffix),
          cardsPrefix,
          cardsDeleteCount: prev.cards.length - cardsPrefix - cardsSuffix,
          formatToken: data.id,
          estimatedRetainedBytes,
          baseFormatToken: prev.formatToken,
          turnDurationPatch: turnDurationLabels && turnDurationPatch(turnDurationLabels, prev.turnDurationLabels),
        })
        return
      }
      if (canApplyPatch && inputBaseline && data.threadedBaseVariant) {
        self.postMessage({
          id: data.id,
          ok: true,
          densityCards: transcriptCards.map((card, index) => densityCardDelivery(card, inputBaseline.cards[index], index)),
          formatToken: data.id,
          estimatedRetainedBytes,
          baseFormatToken: inputBaseline.formatToken,
          turnDurationLabels,
        })
        return
      }
      self.postMessage({ id: data.id, ok: true, transcriptCards, formatToken: data.id, estimatedRetainedBytes, turnDurationLabels })
      return
    }
    // Foreground reads can observe a rewind or a live turn before the list revision advances.
    pages.invalidate(cacheKey(data.session))
    const sessionCacheKey = cacheKey(data.session)
    const separateTurnDurations = data.separateTurnDurations === true
    const cardsVariant = cardsVariantKey(data.density, data.showToolCalls, separateTurnDurations)
    const baseline = lastSentByKey.get(sessionCacheKey) ?? coldDeliveries.get(sessionCacheKey)
    // Asked before the read, so a write landing in between makes the next poll read again.
    const revision = await readTuiTranscriptRevision(data.session)
    if (
      revision &&
      baseline?.revision === revision &&
      baseline.deliveryToken === data.previousDeliveryToken &&
      baseline.cardsVariant === cardsVariant &&
      baseline.parserVersion === blockParsersVersion() &&
      (!baseline.provisional || firstLook(sessionCacheKey))
    ) {
      baseline.requestId = Math.max(baseline.requestId, data.id)
      self.postMessage({
        id: data.id,
        ok: true,
        info: await readTuiSessionInfo(data.session, baseline.currentModel),
        unchanged: true,
        deliveryToken: baseline.deliveryToken,
        estimatedRetainedBytes: baseline.estimatedRetainedBytes,
        provisional: baseline.provisional,
      })
      return
    }
    // Still on screen without its diffs: read it for them, or the kept copy would answer for ever.
    const stayed = baseline?.provisional === true && !firstLook(sessionCacheKey)
    if (preparedDeliveries && revision && !lastSentByKey.has(sessionCacheKey) && !threadingCacheByKey.has(sessionCacheKey)) {
      let prepared = stayed ? null : await loadPrepared(data.session, cardsVariant, revision, IS_TRANSCRIPT_PROCESS)
      // First seen, or left without its diffs until now. One that is growing is followed here instead: every
      // change to it would otherwise reach the reader as a whole new transcript.
      if (
        !prepared &&
        (!baseline || (stayed && baseline.revision === revision)) &&
        worthPreparingElsewhere(data.session, revision) &&
        (await prepareElsewhere({ session: data.session, density: data.density, showToolCalls: data.showToolCalls, separateTurnDurations, complete: stayed }))
      ) {
        prepared = await loadPrepared(data.session, cardsVariant, revision, IS_TRANSCRIPT_PROCESS)
        const cold = coldDeliveries.get(sessionCacheKey)
        if (
          prepared &&
          !prepared.provisional &&
          cold &&
          cold === baseline &&
          cold.deliveryToken === data.previousDeliveryToken &&
          cold.cardsVariant === cardsVariant &&
          cold.parserVersion === blockParsersVersion() &&
          cold.fingerprint === prepared.fingerprint
        ) {
          discardPrepared(prepared)
          cold.provisional = undefined
          cold.requestId = Math.max(cold.requestId, data.id)
          self.postMessage({
            id: data.id,
            ok: true,
            info: await readTuiSessionInfo(data.session, cold.currentModel),
            unchanged: true,
            deliveryToken: cold.deliveryToken,
            estimatedRetainedBytes: cold.estimatedRetainedBytes,
          })
          return
        }
      }
      if (prepared) {
        const { source, turnDurationLabels, estimatedRetainedBytes, currentModel, provisional } = prepared
        if (provisional && !baseline?.provisional) noteLook(sessionCacheKey)
        const info = await readTuiSessionInfo(data.session, currentModel)
        openedPrepared.delete(preparedWindowKey(data.session.sessionId, data.session.provider))
        openedPrepared.set(preparedWindowKey(data.session.sessionId, data.session.provider), { session: data.session, cardsVariant })
        if (openedPrepared.size > THREADING_CACHE_LIMIT) openedPrepared.delete(openedPrepared.keys().next().value!)
        rememberColdDelivery(sessionCacheKey, {
          provisional,
          revision,
          currentModel,
          requestId: data.id,
          deliveryToken: data.id,
          cardsVariant,
          estimatedRetainedBytes,
          parserVersion: blockParsersVersion(),
          count: source.rawMessages.length,
          fingerprint: prepared.fingerprint,
        })
        const tail = keepTailParts(prepared, OPENED_TAIL)
        sendSource({
          id: data.id,
          ok: true,
          info,
          ...source,
          deliveryToken: data.id,
          rawPrefix: 0,
          threadedPrefix: 0,
          cardsPrefix: 0,
          turnDurationLabels,
          estimatedRetainedBytes,
          provisional,
        })
        openedTail = { session: data.session, revision, limit: OPENED_TAIL, window: preparedTail(tail, OPENED_TAIL) }
        return
      }
    }
    const validator =
      baseline &&
      baseline.deliveryToken === data.previousDeliveryToken &&
      baseline.cardsVariant === cardsVariant &&
      baseline.validation?.parserVersion === blockParsersVersion()
        ? baseline.validation
        : undefined
    let source = await readTuiSessionDetailSource(data.session, {
      validation: validator,
      raw: lastSentByKey.get(sessionCacheKey)?.raw,
      diffsMayFollow: firstLook(sessionCacheKey),
    })
    localPluginDiscovery()
    if (source.rawMessages === null) {
      // The worker may have evicted the arrays, or a newer poll may have
      // replaced the delivery while the daemon was checking its pages.
      const current = lastSentByKey.get(sessionCacheKey) ?? coldDeliveries.get(sessionCacheKey)
      if (current && validator && current.validation === validator && validator.parserVersion === blockParsersVersion() && current.requestId <= data.id) {
        current.requestId = data.id
        self.postMessage({
          id: data.id,
          ok: true,
          info: source.info,
          unchanged: true,
          deliveryToken: current.deliveryToken,
          estimatedRetainedBytes: current.estimatedRetainedBytes,
          externalWriter: source.externalWriter,
        })
        return
      }
      source = await readTuiSessionDetailSource(data.session)
    }
    const { info, rawMessages, externalWriter, provisional } = source
    const parserVersion = blockParsersVersion()
    const validation = source.validation && { ...source.validation, parserVersion: blockParsersVersion() }
    const cold = coldDeliveries.get(sessionCacheKey)
    if ((lastSentByKey.get(sessionCacheKey)?.requestId ?? cold?.requestId ?? -1) > data.id) {
      // A slow source read still answers its caller, but cannot replace the
      // newer threading/card baselines (including an unchanged newer read).
      const threadedMessages = buildThreadedMessages(rawMessages)
      await ensureMermaidForTranscript(threadedMessages)
      await ensureAnsiForTranscript(threadedMessages)
      const visible = visibleMessages(threadedMessages, data.showToolCalls)
      const { activeForms, taskRegistry } = buildTranscriptTaskContext(visible)
      const durations = separateTurnDurations ? null : computeTurnDurationsMs(visible)
      const transcriptCards = visible.map((message) =>
        formatTranscriptCard(message, data.density, activeForms, taskRegistry, durations?.get(message.uuid), true),
      )
      sendSource({
        id: data.id,
        ok: true,
        info,
        ...packTranscriptSource(rawMessages, threadedMessages, transcriptCards),
        deliveryToken: data.id,
        rawPrefix: 0,
        threadedPrefix: 0,
        cardsPrefix: 0,
        externalWriter,
        provisional,
        turnDurationLabels: separateTurnDurations ? turnDurationLabelsFor(threadedMessages, data.showToolCalls) : undefined,
        estimatedRetainedBytes: workerTranscriptBytes(info, rawMessages, threadedMessages, transcriptCards),
      })
      return
    }
    if (
      cold &&
      data.previousDeliveryToken === cold.deliveryToken &&
      cold.cardsVariant === cardsVariant &&
      cold.parserVersion === blockParsersVersion() &&
      cold.count === rawMessages.length &&
      matchesColdTranscript(rawMessages, cold.fingerprint)
    ) {
      cold.validation = validation
      cold.requestId = data.id
      cold.revision = revision
      if (cold.provisional && !provisional) void completePrepared(data.session, cardsVariant, revision)
      cold.provisional = provisional
      // Only the freshly read source is temporary. Ask Bun to collect it
      // asynchronously in this worker before more large polls pile up.
      if ((cold.estimatedRetainedBytes ?? 0) >= TRANSCRIPT_CACHE_BYTES) {
        const bun = (globalThis as { Bun?: { gc(sync: boolean): void } }).Bun
        bun?.gc(false)
      }
      self.postMessage({
        id: data.id,
        ok: true,
        info,
        unchanged: true,
        deliveryToken: cold.deliveryToken,
        estimatedRetainedBytes: cold.estimatedRetainedBytes,
        externalWriter,
        provisional,
      })
      return
    }
    finish ??= leases.begin(sessionCacheKey)
    const { threaded: threadedMessages, messages: alignedMessages } = threadMessages(data.session, rawMessages)
    const prev = lastSentByKey.get(sessionCacheKey)

    // threadMessages only returns the prior arrays when every freshly-read
    // message is content-identical. If the client still owns that exact
    // delivery and the card variant is unchanged, there is no formatting or
    // identity-prefix work left to do. This is the common idle-poll path for
    // providers whose source mtime cannot be gated reliably.
    if (
      prev &&
      data.previousDeliveryToken === prev.deliveryToken &&
      prev.cardsVariant === cardsVariant &&
      alignedMessages === prev.raw &&
      threadedMessages === prev.threaded
    ) {
      if (prev.provisional && !provisional) void completePrepared(data.session, cardsVariant, revision)
      if (prev.requestId <= data.id) lastSentByKey.set(sessionCacheKey, { ...prev, provisional, requestId: data.id, validation, revision })
      self.postMessage({
        id: data.id,
        ok: true,
        info,
        unchanged: true,
        deliveryToken: prev.deliveryToken,
        estimatedRetainedBytes: prev.estimatedRetainedBytes,
        externalWriter,
        provisional,
      })
      return
    }

    const transcriptCards = await formatCards(sessionCacheKey, threadedMessages, data.density, data.showToolCalls, true, separateTurnDurations)
    const turnDurationLabels = separateTurnDurations ? turnDurationLabelsFor(threadedMessages, data.showToolCalls) : undefined
    const sharedRaw = prev ? sharedIdentityPrefix(alignedMessages, prev.raw) : 0
    const sharedThread = prev ? sharedIdentityPrefix(threadedMessages, prev.threaded) : 0
    const sharedCards = prev && prev.cardsVariant === cardsVariant ? sharedIdentityPrefix(transcriptCards, prev.cards) : 0
    // A token binds the worker baseline to the exact arrays the client still
    // owns. Prefix/length equality proves the transcript is unchanged; the
    // token prevents concurrent reads or a client eviction from reusing a
    // different baseline. Mutations, truncations and card-variant changes all
    // fall through to the array delivery below.
    const canReusePreviousDelivery = Boolean(
      prev &&
      data.previousDeliveryToken === prev.deliveryToken &&
      prev.cardsVariant === cardsVariant &&
      prev.raw.length === alignedMessages.length &&
      prev.threaded.length === threadedMessages.length &&
      prev.cards.length === transcriptCards.length &&
      sharedRaw === alignedMessages.length &&
      sharedThread === threadedMessages.length &&
      sharedCards === transcriptCards.length,
    )
    changed = !canReusePreviousDelivery
    const deliveryToken = canReusePreviousDelivery && prev ? prev.deliveryToken : data.id
    const estimatedRetainedBytes =
      canReusePreviousDelivery && prev?.estimatedRetainedBytes !== undefined
        ? prev.estimatedRetainedBytes
        : workerTranscriptBytes(info, alignedMessages, threadedMessages, transcriptCards)
    if ((lastSentByKey.get(sessionCacheKey)?.requestId ?? cold?.requestId ?? -1) <= data.id) {
      coldDeliveries.delete(sessionCacheKey)
      lastSentByKey.set(sessionCacheKey, {
        revision,
        provisional,
        currentModel: info?.currentModel,
        parserVersion,
        validation,
        requestId: data.id,
        raw: alignedMessages,
        threaded: threadedMessages,
        cards: transcriptCards,
        cardsVariant,
        deliveryToken,
        estimatedRetainedBytes,
        turnDurationLabels,
      })
    }
    sessionBudget.touch(sessionCacheKey, estimatedRetainedBytes)
    trimSessionBudget()
    if (canReusePreviousDelivery) {
      if (prev?.provisional && !provisional) void completePrepared(data.session, cardsVariant, revision)
      self.postMessage({ id: data.id, ok: true, info, unchanged: true, deliveryToken, externalWriter, provisional, estimatedRetainedBytes })
      return
    }
    // Only omit a prefix when this request captured the matching delivery.
    // Concurrent reads and client eviction otherwise receive complete arrays.
    const suffixOnly = Boolean(prev && data.previousDeliveryToken === prev.deliveryToken && prev.cardsVariant === cardsVariant)
    seedAppendedMessages(prev?.raw, alignedMessages, sharedRaw)
    const rawPrefix = suffixOnly && prev ? sourceDeliveryPrefix(sharedRaw, prev.raw.length, alignedMessages.length) : sharedRaw
    const threadedPrefix = suffixOnly && prev ? sourceDeliveryPrefix(sharedThread, prev.threaded.length, threadedMessages.length) : sharedThread
    const cardsPrefix = suffixOnly && prev ? sourceDeliveryPrefix(sharedCards, prev.cards.length, transcriptCards.length) : sharedCards
    const packed = packTranscriptSource(
      suffixOnly ? alignedMessages.slice(rawPrefix) : alignedMessages,
      suffixOnly ? threadedMessages.slice(threadedPrefix) : threadedMessages,
      suffixOnly ? transcriptCards.slice(cardsPrefix) : transcriptCards,
      threadedMessages,
      alignedMessages,
    )
    // The first read of a session nobody has read since it last changed: keep it for the next. One
    // kept without its diffs is replaced once they are known.
    const prepare = preparedDeliveries && revision && !externalWriter && (!prev || (prev.provisional && !provisional))
    sendSource(
      {
        id: data.id,
        ok: true,
        info,
        suffixOnly,
        sharedRaw,
        ...packed,
        deliveryToken,
        estimatedRetainedBytes,
        baseDeliveryToken: prev?.deliveryToken,
        rawPrefix,
        threadedPrefix,
        cardsPrefix,
        externalWriter,
        provisional,
        // A suffix delivery is applied to the client's copy of `prev`, so its
        // labels can be a patch against prev's; anything else carries them whole.
        turnDurationLabels: suffixOnly ? undefined : turnDurationLabels,
        turnDurationPatch: suffixOnly && turnDurationLabels ? turnDurationPatch(turnDurationLabels, prev?.turnDurationLabels) : undefined,
      },
      Boolean(prepare) && !suffixOnly,
    )
    if (prepare) {
      const bytes = encodePrepared({
        revision,
        provisional,
        currentModel: info?.currentModel ?? null,
        fingerprint: coldTranscriptFingerprint(alignedMessages),
        turnDurationLabels,
        estimatedRetainedBytes,
        source: suffixOnly ? packTranscriptSource(alignedMessages, threadedMessages, transcriptCards) : packed,
      })
      if (bytes) void storePrepared(data.session, cardsVariant, bytes)
    }
  } catch (err) {
    self.postMessage({
      id: data.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    })
  } finally {
    finish?.(changed)
    opened?.()
    if (large) collectIfCrowded()
    collector.worked()
  }
}

// This isolate runs its own Codex app-server, and a resume would make it the
// thread's writer — taking the thread from the main isolate's sends. It answers
// Codex models from what is learned and leaves unknown ones to the main isolate.
disallowCodexModelResume()
startRawHeapSampler('threading')

// The first request is the session list, and most of what it takes is loading the provider's
// package. This worker starts before the app has loaded, so do that part meanwhile.
if (!isRemoteAttached()) {
  void getConfiguredProvider()
    .then((provider) => {
      if (provider !== 'all') return getSessionAdapter(provider)
    })
    .then(collectAfterLoading, () => {})
}
