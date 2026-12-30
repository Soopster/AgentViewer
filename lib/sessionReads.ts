// The read half of the session router.
//
// Every read/metadata op — list, session info, title/tag, delete, transcript
// window, subagents, models, composer options, slash commands, diagnostics —
// routes through a `SessionAdapter` (lib/adapters/types.ts). This module owns
// that routing plus the shared work each read ends with: provider-instance
// provenance, inbox ordering, and the search-index mirror. Adapters return only
// their provider's own data.
//
// **It exists as its own module for memory** (load-bearing). These routers used
// to live in lib/sessionBackend.ts, whose other half is the send path — every
// provider's client, harness, and SDK. Reading a session therefore evaluated
// the machinery for sending one: ~72MB of physical footprint against ~16MB for
// the read path's own dependencies. That mattered twice over in the TUI, whose
// transcript Worker is a separate JS VM that only ever reads and was paying the
// send path's cost in full, on top of the main isolate's copy.
//
// So: **nothing here may import lib/sessionBackend.ts, any provider client, or
// any provider SDK.** Adapters load on demand (lib/adapters/registry.ts), so a
// process materializes only the providers it actually talks to. sessionBackend
// re-exports everything below, so its own callers are unaffected.

import type { EarlierHistory } from './earlierHistory'
import type { StoredSubagent } from './subagentActivity'
import { type Part, foldedSessionCount, conversationList, conversationSession, latest, partFor, segments } from './conversations/store'
import { transcriptPrefix, withoutHistory } from './conversations/history'

// Type-only, so it is erased at runtime and does not put a provider SDK back
// into this module's graph — the whole point of the file.
import { withoutTrashed } from './panels/trashStore'
import type { ContextTier as CopilotContextTier } from '@microsoft/copilot-sdk'
import type {
  AgentProvider,
  ContextUsage,
  Session,
  SessionComposerOptions,
  SessionDiagnosticSection,
  SessionInfo,
  SessionMessage,
  SessionModelInfo,
  SubagentSummary,
} from './types'
import type { ListFreshness, MessageListParams, SessionMessageWindow } from './adapters/types'
import { getSessionAdapter, unsupported } from './adapters/registry'
import { getLoadedProviderRuntime } from './extensions/providers/registry'
import { pickMessages } from './plugins/planReview'
import { delegateForInfo, delegateForMessages } from './sessionReadDelegate'
import { PROVIDER_MANAGED_PERMISSION_OPTIONS } from './adapters/shared'
import { getConfiguredProvider } from './providerState'
import { rememberSessionInstances, withSessionInstance } from './sessionInstances'
import {
  currentProviderInstance,
  currentProviderInstanceId,
  listProviderInstances,
  resolveProviderInstance,
  withProviderInstance,
  type ProviderInstance,
} from './providerInstances'
import { readSessionInboxStates } from './sessionInbox'
import { promptAsWritten } from './sessionDisplayTitle'
import { isSessionRecapFresh, sessionRecapKey } from './sessionRecap'
import { readSessionRecaps, readSessionRecapsEnabled } from './sessionRecapStore'
import { removePersistedSession, syncPersistedSessionMessages, syncPersistedSessions } from './sessionPersistence'
import { timeAsync } from './perfLog'
import { createTrailingPace } from './trailingPace'
import { forgetPreparedTranscripts } from './preparedTranscripts'
import { forgetKeptTail, keepTail, preparedWindowsEnabled, readKeptTail, type KeptTail } from './preparedWindows'
import { pluginsMayPresentToolCards, toolCardsRevision } from './plugins/toolCardsGate'
import { withTimeout } from './withTimeout'
import { PROVIDER_MODEL_DISCOVERY_TIMEOUT_MS } from './providerWarmup'
import { messagesUsageTally } from './session-index/messages'

export type ListParams = {
  limit: number
  offset: number
  dir?: string
  includeWorktrees?: boolean
  provider?: AgentProvider | 'all'
  providerInstanceId?: string
  /** A named provider and no instance means all of its instances, not the default one. */
  everyInstance?: boolean
  freshness?: ListFreshness
}

export type ViewSessionModels = {
  models: SessionModelInfo[]
  currentModel: string | null
  currentContextTier?: CopilotContextTier | null
  contextUsage: ContextUsage | null
}

export async function resolveProvider(provider?: AgentProvider): Promise<AgentProvider> {
  const resolved = provider ?? (await getConfiguredProvider())
  if (resolved === 'all') {
    throw new Error('provider is required when all providers are active')
  }
  return resolved
}

// ── Transcript windowing ─────────────────────────────────────────────────────

function tailWindow(messages: SessionMessage[], limit: number, replace: boolean): SessionMessageWindow {
  const total = messages.length
  const offset = Math.max(total - limit, 0)
  return { offset, total, messages: messages.slice(offset), ...(replace ? { replace: true } : {}) }
}

export function windowForParams(messages: SessionMessage[], params: MessageListParams): SessionMessageWindow {
  const total = messages.length
  if (params.tail) return tailWindow(messages, params.limit, false)
  const offset = Math.max(params.offset, 0)
  // A caller that names the uuid it expects at `offset` is asking us to prove
  // its cursor still means what it meant. If the transcript was rewritten
  // underneath it, hand back a replace-tail rather than a window it would
  // merge into the wrong place. See MessageListParams.expectUuid.
  if (params.expectUuid && offset < total && messages[offset]?.uuid !== params.expectUuid) {
    return tailWindow(messages, params.limit, true)
  }
  return { offset, total, messages: messages.slice(offset, offset + params.limit) }
}

// ── Search-index mirroring ───────────────────────────────────────────────────

// Session list polling usually returns the same metadata every few seconds.
// Avoid opening the SQLite index for identical pages while keeping the cache
// brief enough that different views still refresh opportunistically.
const SESSION_LIST_PERSIST_TTL = 30_000
type SessionListPersistCacheEntry = { signature: string; ts: number }
const persistedSessionListSignatures = new Map<string, SessionListPersistCacheEntry>()

function prunePersistedSessionListSignatures() {
  const deadline = Date.now() - SESSION_LIST_PERSIST_TTL * 3
  for (const [key, entry] of persistedSessionListSignatures) {
    if (entry.ts < deadline) persistedSessionListSignatures.delete(key)
  }
}

function sessionsPersistSignature(sessions: Session[]): string {
  return JSON.stringify(
    sessions.map((session) => [
      session.provider ?? 'claude',
      session.sessionId,
      session.summary ?? '',
      session.customTitle ?? '',
      session.firstPrompt ?? '',
      session.cwd ?? '',
      session.tag ?? '',
      session.createdAt ?? '',
      session.lastModified ?? '',
    ]),
  )
}

async function syncSessionsBestEffort(sessions: Session[]): Promise<void> {
  if (sessions.length === 0) return

  const listKey = sessions.map((session) => `${session.providerInstanceId ?? session.provider ?? 'claude'}:${session.sessionId}`).join('|')
  const signature = sessionsPersistSignature(sessions)
  const cached = persistedSessionListSignatures.get(listKey)
  if (cached && cached.signature === signature && Date.now() - cached.ts < SESSION_LIST_PERSIST_TTL) return

  try {
    await syncPersistedSessions(sessions)
    prunePersistedSessionListSignatures()
    persistedSessionListSignatures.set(listKey, { signature, ts: Date.now() })
  } catch {
    // Brumby should keep working if the local analytics index is unreadable.
  }
}

// Tracks the last signature we successfully persisted for each session, so that
// repeated polls (SSE pump @ 1.5 s, GET fallback @ 2 s) don't open a SQLite write
// transaction every tick when nothing has actually changed.
// LRU-capped: a long-running dev server mints a fresh session id on every
// `claude`/`codex` invocation, so an uncapped map grows one entry per distinct
// session forever (a slow but unbounded leak on idle long-open tabs). The cap is
// far above the working set; evicting a cold session just costs one redundant
// no-op re-sync the next time it's polled.
const PERSISTED_MESSAGES_SIGNATURE_MAX = 512
const persistedMessagesSignature = new Map<string, string>()

function rememberPersistedMessagesSignature(key: string, signature: string): void {
  if (persistedMessagesSignature.has(key)) persistedMessagesSignature.delete(key)
  persistedMessagesSignature.set(key, signature)
  while (persistedMessagesSignature.size > PERSISTED_MESSAGES_SIGNATURE_MAX) {
    const oldest = persistedMessagesSignature.keys().next().value
    if (oldest === undefined) break
    persistedMessagesSignature.delete(oldest)
  }
}

function messagesPersistSignature(messages: SessionMessage[]): string {
  if (messages.length === 0) return '0::'
  const last = messages[messages.length - 1]
  return `${messages.length}:${last.uuid ?? ''}:${last.timestamp ?? ''}:${messagesUsageTally(messages)}`
}

// A running turn changes the transcript on every poll, and indexing it is work
// the reader should not pay for each time.
const messageIndexPace = createTrailingPace(5_000)

async function syncMessagesBestEffort(provider: AgentProvider, sessionId: string, messages: SessionMessage[]): Promise<void> {
  const instanceId = currentProviderInstanceId(provider)
  const key = `${instanceId}:${provider}:${sessionId}`
  const durableMessages = messages.filter((message) => message.ephemeral !== true)
  const signature = messagesPersistSignature(durableMessages)
  if (persistedMessagesSignature.get(key) === signature) {
    // Refresh LRU recency so an actively-polled (but unchanged) session isn't
    // evicted by a burst of newly-created session ids.
    rememberPersistedMessagesSignature(key, signature)
    return
  }
  await messageIndexPace.run(key, async () => {
    try {
      // Stamp the full history only on an actual index write. Neither the
      // durable filter nor the persistence signature depends on provenance.
      await syncPersistedSessionMessages(
        provider,
        sessionId,
        durableMessages.map((message) => messageForProviderInstance(message, instanceId)),
      )
      rememberPersistedMessagesSignature(key, signature)
    } catch {
      // Persistence is opportunistic and must not break live provider reads.
    }
  })
}

export async function removePersistedSessionBestEffort(provider: AgentProvider, sessionId: string, providerInstanceId?: string): Promise<void> {
  forgetKeptTail(sessionId)
  void forgetPreparedTranscripts(sessionId).catch(() => {})
  // A run still waiting would put the deleted session back.
  messageIndexPace.cancel((key) => key.endsWith(`:${provider}:${sessionId}`))
  try {
    await removePersistedSession(provider, sessionId, providerInstanceId)
  } catch {
    // Local index cleanup is opportunistic and should not mask provider deletes.
  }
}

/** Drop the list-signature cache. The index rebuild clears the SQLite mirror
 *  out from under it, so every cached "already persisted this page" answer is
 *  stale by definition. */
export function clearPersistedSessionListSignatures(): void {
  persistedSessionListSignatures.clear()
}

/** Sizes of the two write-avoidance caches, for the memory diagnostics readout. */
export function persistSignatureCacheDiagnostics(): { messages: number; sessionLists: number } {
  return {
    messages: persistedMessagesSignature.size,
    sessionLists: persistedSessionListSignatures.size,
  }
}

// ── Provider-instance provenance ─────────────────────────────────────────────

export function applyProviderInstance<T extends Session | SessionMessage | SessionInfo>(value: T, instance: ProviderInstance): T {
  return {
    ...value,
    provider: instance.provider,
    providerInstanceId: instance.id,
    providerDisplayName: instance.displayName,
    ...(instance.accentColor ? { providerAccentColor: instance.accentColor } : {}),
  }
}

// Provider adapters deliberately cache their normalized SessionMessage object
// graphs. Adding provider-instance provenance with an unconditional object
// spread discarded that identity on every poll, forcing downstream threading
// and virtual-row caches to redo work even when the transcript was unchanged.
// Cache one lightweight variant per raw message+instance without mutating the
// adapter-owned object (Claude/Codex instances can legitimately share ids).
const providerInstanceMessageVariants = new WeakMap<SessionMessage, Map<string, SessionMessage>>()
function messageForProviderInstance(message: SessionMessage, instanceId: string): SessionMessage {
  if (message.providerInstanceId === instanceId) return message
  let variants = providerInstanceMessageVariants.get(message)
  if (!variants) {
    variants = new Map<string, SessionMessage>()
    providerInstanceMessageVariants.set(message, variants)
  }
  const cached = variants.get(instanceId)
  if (cached) return cached
  const marked = { ...message, providerInstanceId: instanceId }
  variants.set(instanceId, marked)
  return marked
}

/** Attach each session's recap while recaps are on and it still describes the latest turn. */
async function applyRecaps(sessions: Session[]): Promise<Session[]> {
  if (!(await readSessionRecapsEnabled())) return sessions
  const recaps = await readSessionRecaps()
  if (Object.keys(recaps).length === 0) return sessions
  return sessions.map((session) => {
    const recap = recaps[sessionRecapKey(session.provider ?? 'claude', session.providerInstanceId, session.sessionId)]
    return isSessionRecapFresh(recap, session.lastModified) ? { ...session, recap } : session
  })
}

async function applyInboxStates(sessions: Session[]): Promise<Session[]> {
  const states = await readSessionInboxStates(sessions)
  const decorated = sessions.map((session) => {
    const provider = session.provider ?? 'claude'
    const key = `${session.providerInstanceId ?? provider}:${provider}:${session.sessionId}`
    const inbox = states.get(key)
    if (!inbox) return session
    // Snoozes expire naturally; keep the persisted state so the next explicit
    // snooze can still be audited, but expose only currently active snoozes.
    return inbox.snoozedUntil && inbox.snoozedUntil <= Date.now() ? { ...session, inbox: { ...inbox, snoozedUntil: undefined } } : { ...session, inbox }
  })
  return decorated
    .map((session, index) => ({ session, index }))
    .sort((a, b) => {
      const rank = (session: Session) => {
        if (session.inbox?.pinnedAt) return 0
        if (session.inbox?.snoozedUntil && session.inbox.snoozedUntil > Date.now()) return 2
        if (session.inbox?.settledAt) return 3
        return 1
      }
      const rankDiff = rank(a.session) - rank(b.session)
      if (rankDiff !== 0) return rankDiff
      if (rank(a.session) === 0) return (a.session.inbox?.pinOrder ?? 0) - (b.session.inbox?.pinOrder ?? 0)
      return a.index - b.index
    })
    .map(({ session }) => session)
}

/**
 * An `acp` agent may be a CLI this app also reads natively — `opencode acp` and
 * `copilot --acp` list the very sessions the OpenCode and Copilot adapters do.
 * In a merged view the native row is the richer one (fork, share, models), so
 * the ACP copy of the same session id is dropped.
 */
export function dropAcpDuplicates(sessions: Session[]): Session[] {
  const native = new Set(sessions.filter((session) => session.provider !== 'acp').map((session) => session.sessionId))
  return native.size ? sessions.filter((session) => session.provider !== 'acp' || !native.has(session.sessionId)) : sessions
}

// ── Read routers ─────────────────────────────────────────────────────────────

/** Listings show the opening prompt, which ends with whatever context was added to it. */
function withPromptsAsWritten(session: Session): Session {
  const summary = session.summary && promptAsWritten(session.summary)
  const firstPrompt = session.firstPrompt && promptAsWritten(session.firstPrompt)
  return summary === session.summary && firstPrompt === session.firstPrompt ? session : { ...session, summary, firstPrompt }
}

export function listViewSessions(params: ListParams): Promise<Session[]> {
  return timeAsync('listViewSessions', () => listViewSessionsImpl(params))
}

async function listViewSessionsImpl(params: ListParams): Promise<Session[]> {
  const provider = params.provider ?? (await getConfiguredProvider())

  // Every listing ends the same way — stamp instance identity, apply inbox
  // ordering, mirror into the search index — so that tail lives here once
  // instead of in each adapter.
  const folded = await foldedSessionCount()
  const finish = async (sessions: Session[], instances?: Set<string>): Promise<Session[]> => {
    const visible = await conversationList(sessions.map(withPromptsAsWritten), {
      ...params,
      provider,
      instances,
      offset: instances || folded ? params.offset : 0,
      instance: instances ? undefined : (params.providerInstanceId ?? currentProviderInstanceId(provider as AgentProvider)),
    })
    const decorated = await applyRecaps(await applyInboxStates(visible))
    await syncSessionsBestEffort(decorated)
    return withoutTrashed(decorated)
  }

  // A caller that names `acp` and no agent (the TUI, which has no instance
  // picker) is asking for every configured agent's sessions, not the default's.
  // The TUI asks the same of any provider (`everyInstance`): a second Claude
  // account's sessions sit beside the first's, each row under its own name.
  const everyAcpAgent = provider !== 'all' && (provider === 'acp' || params.everyInstance === true) && !params.providerInstanceId && !currentProviderInstance()
  if (provider === 'all' || everyAcpAgent) {
    const combinedLimit = params.limit + params.offset + folded
    // The two built-in ACP transports reach sessions the native Claude and Codex
    // adapters already list, so they would only duplicate them here. A custom
    // ACP agent's sessions exist nowhere else and do contribute.
    const instances = (await listProviderInstances()).filter((instance) =>
      everyAcpAgent ? instance.provider === provider : instance.provider !== 'claude-acp' && instance.provider !== 'codex-acp',
    )
    const pages = await Promise.all(
      instances.map((instance) =>
        withProviderInstance(instance.id, instance.provider, async () => {
          const adapter = await getSessionAdapter(instance.provider)
          if (!adapter.listSessions) return []
          const page = await adapter.listSessions({
            ...params,
            provider: instance.provider,
            providerInstanceId: instance.id,
            limit: combinedLimit,
            offset: 0,
          })
          rememberSessionInstances(
            instance.provider,
            page.map((session) => session.sessionId),
            instance.id,
          )
          return page.map((session) => applyProviderInstance(session, instance))
        }),
      ),
    )
    const merged = dropAcpDuplicates(pages.flat()).sort((a, b) => {
      const aTime = Number(a.lastModified ?? a.createdAt ?? 0)
      const bTime = Number(b.lastModified ?? b.createdAt ?? 0)
      return bTime - aTime
    })
    return finish(merged, new Set(instances.map((i) => i.id)))
  }

  const instance = await resolveProviderInstance(params.providerInstanceId, provider)
  if (currentProviderInstanceId(provider) !== instance.id) {
    return withProviderInstance(instance.id, provider, () =>
      listViewSessionsImpl({
        ...params,
        provider,
        providerInstanceId: instance.id,
      }),
    )
  }

  const adapter = await getSessionAdapter(provider)
  if (!adapter.listSessions) return []
  const page = await adapter.listSessions(folded && params.offset ? { ...params, limit: params.limit + params.offset, offset: 0 } : params)
  rememberSessionInstances(
    provider,
    page.map((session) => session.sessionId),
    instance.id,
  )
  return finish(page.map((session) => applyProviderInstance(session, instance)))
}

/** The instance this call runs under, when a caller chose one; a default leaves the reader to look up the session's own. */
function chosenInstanceId(provider: AgentProvider): string | undefined {
  const current = currentProviderInstance()
  return current?.provider === provider && !current.isDefault ? current.id : undefined
}

export async function readViewSessionInfo(sessionId: string, providerOverride?: AgentProvider, providerInstanceId?: string): Promise<SessionInfo | null> {
  const provider = await resolveProvider(providerOverride)
  const delegate = delegateForInfo(!!getLoadedProviderRuntime(provider))
  if (delegate) return delegate.readInfo(sessionId, provider, providerInstanceId ?? chosenInstanceId(provider))
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readSessionInfo) return null
  const read = async () => {
    const part = await partFor({ provider, providerInstanceId: currentProviderInstanceId(provider), sessionId })
    const linked = part && latest(part) ? conversationSession(part.thread) : null
    if (linked?.isPending) return linked
    const native = await adapter.readSessionInfo!(sessionId)
    const info = linked && native ? { ...native, summary: linked.summary, cwd: linked.cwd } : (native ?? linked)
    const instance = currentProviderInstance()
    return info && instance?.provider === provider ? applyProviderInstance(info, instance) : info
  }
  return providerInstanceId ? withProviderInstance(providerInstanceId, provider, read) : withSessionInstance(provider, sessionId, read)
}

export async function patchViewSession(sessionId: string, body: Record<string, unknown>, providerOverride?: AgentProvider): Promise<void> {
  const provider = await resolveProvider(providerOverride)
  return withSessionInstance(provider, sessionId, () => patchSession(provider, sessionId, body))
}

async function patchSession(provider: AgentProvider, sessionId: string, body: Record<string, unknown>): Promise<void> {
  const adapter = await getSessionAdapter(provider)
  if ('title' in body) {
    if (body.title !== null && body.title !== undefined && typeof body.title !== 'string') {
      throw new Error('title must be a string')
    }
    if (!adapter.setTitle) unsupported(provider, 'setTitle')
    await adapter.setTitle(sessionId, (body.title as string | null | undefined) ?? null)
    return
  }
  if ('tag' in body) {
    if (body.tag !== null && body.tag !== undefined && typeof body.tag !== 'string') {
      throw new Error('tag must be a string or null')
    }
    if (!adapter.setTag) unsupported(provider, 'setTag')
    await adapter.setTag(sessionId, (body.tag as string | null | undefined) ?? null)
    return
  }
  throw new Error('title or tag required')
}

export async function deleteViewSession(sessionId: string, providerOverride?: AgentProvider): Promise<void> {
  const provider = await resolveProvider(providerOverride)
  return withSessionInstance(provider, sessionId, () => deleteSession(provider, sessionId))
}

async function deleteSession(provider: AgentProvider, sessionId: string): Promise<void> {
  const adapter = await getSessionAdapter(provider)
  if (!adapter.deleteSession) unsupported(provider, 'deleteSession')
  await adapter.deleteSession(sessionId)
  // Index removal is the router's job: every provider that can delete needs it,
  // and an adapter that forgot would leave the session searchable forever.
  const instanceId = currentProviderInstanceId(provider)
  await removePersistedSessionBestEffort(provider, sessionId, instanceId)
  const { removeSessionLocalData } = await import('./sessionLocalData')
  await removeSessionLocalData(provider, sessionId, instanceId)
}

/** A qualified target bypasses the remembered-instance fallback, even for a default instance. */
export function listViewSessionMessageWindow(
  sessionId: string,
  params: MessageListParams,
  providerOverride?: AgentProvider,
  providerInstanceId?: string,
): Promise<SessionMessageWindow> {
  return timeAsync('listViewSessionMessageWindow', () => listViewSessionMessageWindowImpl(sessionId, params, providerOverride, providerInstanceId))
}

async function listViewSessionMessageWindowImpl(
  sessionId: string,
  params: MessageListParams,
  providerOverride?: AgentProvider,
  providerInstanceId?: string,
): Promise<SessionMessageWindow> {
  const provider = await resolveProvider(providerOverride)
  const delegate = delegateForMessages(provider, params, !!getLoadedProviderRuntime(provider))
  if (delegate) return delegate.readMessageWindow(sessionId, params, provider, providerInstanceId ?? chosenInstanceId(provider))
  const read = async () => {
    const window = await readMessageWindow(provider, sessionId, params)
    return params.only ? { ...window, messages: pickMessages(window.messages, params.only) } : window
  }
  return providerInstanceId ? withProviderInstance(providerInstanceId, provider, read) : withSessionInstance(provider, sessionId, read)
}

/**
 * Identifies what a whole-transcript read would return now, without making one. Null when nothing
 * can say: the provider has no revision, or the answer is assembled from more than its transcript.
 */
export async function readViewTranscriptRevision(sessionId: string, provider: AgentProvider, providerInstanceId?: string): Promise<string | null> {
  const cards = await toolCardsRevision()
  if (cards === null) return null
  const read = async () => {
    const adapter = await getSessionAdapter(provider)
    if (!adapter.readTranscriptRevision) return null
    const instance = currentProviderInstanceId(provider)
    if (await partFor({ provider, providerInstanceId: instance, sessionId })) return null
    const revision = await adapter.readTranscriptRevision(sessionId)
    return revision && JSON.stringify([instance, revision, cards])
  }
  return providerInstanceId ? withProviderInstance(providerInstanceId, provider, read) : withSessionInstance(provider, sessionId, read)
}

// Parts are immutable within a catalog revision. Reuse the same rows on idle polls.
const prefixes = new WeakMap<Part, SessionMessage[]>()
async function conversationPrefix(part: Part) {
  const cached = prefixes.get(part)
  if (cached) return cached
  const rows = transcriptPrefix(await segments(part), part.thread.parts[part.index].target, part.thread.id)
  prefixes.set(part, rows)
  return rows
}

/** `windowForParams` over a transcript of which only the end is held; null when the window starts before it. */
export function windowFromTail({ total, messages }: Pick<KeptTail, 'total' | 'messages'>, params: MessageListParams): SessionMessageWindow | null {
  const start = total - messages.length
  const last = (replace: boolean): SessionMessageWindow | null => {
    const offset = Math.max(total - params.limit, 0)
    return offset < start ? null : { offset, total, messages: messages.slice(offset - start), ...(replace ? { replace: true } : {}) }
  }
  if (params.tail) return last(false)
  const offset = Math.max(params.offset, 0)
  if (offset < start) return null
  if (params.expectUuid && offset < total && messages[offset - start]?.uuid !== params.expectUuid) return last(true)
  return { offset, total, messages: messages.slice(offset - start, offset - start + params.limit) }
}

async function readMessageWindow(provider: AgentProvider, sessionId: string, params: MessageListParams): Promise<SessionMessageWindow> {
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readAllMessages) unsupported(provider, 'readAllMessages')
  const instanceId = currentProviderInstanceId(provider)
  const target = { provider, providerInstanceId: instanceId, sessionId }
  const part = await partFor(target)
  // Asked before the read: a change during it leaves the kept end under a revision that never returns.
  const revision = !part && preparedWindowsEnabled() ? ((await adapter.readTranscriptRevision?.(sessionId)) ?? null) : null
  const key = revision && JSON.stringify([provider, instanceId, revision])
  const held = key ? await readKeptTail(sessionId, key) : null
  const kept = held?.diffsFollow && !params.diffsMayFollow ? null : held
  const keptPage = kept && windowFromTail(kept, params)
  if (keptPage) return withPluginToolCards(provider, instanceId, sessionId, kept.diffsFollow ? { ...keptPage, diffsFollow: true } : keptPage)
  const pending = part && latest(part) && part.thread.pending
  const {
    messages: native,
    externalWriter,
    provisional,
    diffsFollow,
  } = pending ? { messages: [], externalWriter: false, provisional: false, diffsFollow: false } : await adapter.readAllMessages(sessionId, params)
  const raw = part?.index ? withoutHistory(native, part.thread.id) : native
  // Slice after joining, so offsets and cursor validation cover the whole conversation.
  // Only the native messages go into this provider's search index.
  const prefix = part?.index ? await conversationPrefix(part) : []
  const page = windowForParams(prefix.length ? prefix.concat(raw) : raw, params)
  const messages = page.messages.map((message, i) => (i + page.offset < prefix.length ? message : messageForProviderInstance(message, instanceId)))
  await syncMessagesBestEffort(provider, sessionId, raw)
  if (key && !kept && !externalWriter && (!provisional || diffsFollow))
    keepTail(
      sessionId,
      key,
      raw.map((message) => messageForProviderInstance(message, instanceId)),
      diffsFollow,
    )
  const window = await withPluginToolCards(provider, instanceId, sessionId, { ...page, messages, ...(diffsFollow ? { diffsFollow } : {}) })
  return externalWriter || provisional ? { ...window, ...(externalWriter && { externalWriter }), ...(provisional && { provisional }) } : window
}

/** Plugin presentations of tool calls, when any enabled plugin offers them (lib/plugins/toolCards.ts). */
async function withPluginToolCards(
  provider: AgentProvider,
  instanceId: string | undefined,
  sessionId: string,
  window: SessionMessageWindow,
): Promise<SessionMessageWindow> {
  if (!pluginsMayPresentToolCards()) return window
  try {
    const { annotatePluginToolCards } = await import('./plugins/toolCards')
    return { ...window, messages: await annotatePluginToolCards(provider, instanceId, sessionId, window.messages) }
  } catch (error) {
    console.error('[plugins] tool cards unavailable:', error)
    return window
  }
}

export async function listViewSessionMessages(
  sessionId: string,
  params: MessageListParams,
  providerOverride?: AgentProvider,
  providerInstanceId?: string,
): Promise<SessionMessage[]> {
  const { messages } = await listViewSessionMessageWindow(sessionId, params, providerOverride, providerInstanceId)
  return messages
}

export async function listViewEarlierMessages(sessionId: string, before: string, providerOverride?: AgentProvider): Promise<EarlierHistory> {
  const provider = await resolveProvider(providerOverride)
  return withSessionInstance(provider, sessionId, async () => {
    const adapter = await getSessionAdapter(provider)
    const { messages, before: next } = (await adapter.readEarlierMessages?.(sessionId, before)) ?? { messages: [] }
    const instanceId = currentProviderInstanceId(provider)
    return { messages: messages.map((message) => messageForProviderInstance(message, instanceId)), before: next }
  })
}

export async function getViewSubagentMessages(
  sessionId: string,
  agentId: string,
  providerOverride?: AgentProvider,
  providerInstanceId?: string,
): Promise<SessionMessage[]> {
  const provider = await resolveProvider(providerOverride)
  const adapter = await getSessionAdapter(provider)
  // A provider without subagents genuinely has none — empty is the answer, not
  // a failure to look.
  if (!adapter.readSubagentMessages) return []
  const read = () => adapter.readSubagentMessages!(sessionId, agentId)
  return providerInstanceId ? withProviderInstance(providerInstanceId, provider, read) : withSessionInstance(provider, sessionId, read)
}

/**
 * Lightweight per-subagent summary (message count + aggregate token usage,
 * not full content) for sidebar nesting. Claude subagents aren't real
 * top-level sessions, so this is how the sidebar learns they exist at all.
 */
export async function getClaudeSubagentSummaries(sessionId: string, providerOverride?: AgentProvider, providerInstanceId?: string): Promise<SubagentSummary[]> {
  const provider = await resolveProvider(providerOverride)
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readSubagentSummaries) return []
  const read = () => adapter.readSubagentSummaries!(sessionId)
  return providerInstanceId ? withProviderInstance(providerInstanceId, provider, read) : withSessionInstance(provider, sessionId, read)
}

/** Sub-agents at work in a session, from what they have saved. The caller decides whether a live registry knows better. */
export async function getViewWorkingSubagents(sessionId: string, provider: AgentProvider, providerInstanceId?: string): Promise<StoredSubagent[]> {
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readWorkingSubagents) return []
  const read = () => adapter.readWorkingSubagents!(sessionId)
  return providerInstanceId ? withProviderInstance(providerInstanceId, provider, read) : withSessionInstance(provider, sessionId, read)
}

// Model discovery is read-only but can be one of the slowest control-plane
// calls on custom endpoints. Share concurrent web/TUI reads for the same
// provider session so a cold catalog/auth handshake happens once, and bound it
// with the explicit-model allowance so a dead endpoint cannot leave the
// composer in `modelsLoading` forever.
const sessionModelReadsInFlight = new Map<string, Promise<ViewSessionModels>>()

export async function readViewSessionModels(sessionId: string, providerOverride?: AgentProvider): Promise<ViewSessionModels> {
  const provider = await resolveProvider(providerOverride)
  return withSessionInstance(provider, sessionId, () => readSessionModels(provider, sessionId))
}

async function readSessionModels(provider: AgentProvider, sessionId: string): Promise<ViewSessionModels> {
  const adapter = await getSessionAdapter(provider)
  // A provider with no model-listing RPC (ACP) degrades the picker to "no
  // choices" rather than failing the whole session view around it.
  if (!adapter.readModels) return { models: [], currentModel: null, contextUsage: null }
  const key = `${currentProviderInstanceId(provider)}:${provider}:${sessionId}`
  const existing = sessionModelReadsInFlight.get(key)
  if (existing) return existing
  const read = withTimeout(adapter.readModels(sessionId), PROVIDER_MODEL_DISCOVERY_TIMEOUT_MS, `${provider} model discovery`)
  sessionModelReadsInFlight.set(key, read)
  try {
    return await read
  } finally {
    if (sessionModelReadsInFlight.get(key) === read) sessionModelReadsInFlight.delete(key)
  }
}

export async function readViewSessionComposerOptions(sessionId: string, providerOverride?: AgentProvider): Promise<SessionComposerOptions> {
  const provider = await resolveProvider(providerOverride)
  const adapter = await getSessionAdapter(provider)
  // The default is the honest answer for a provider whose CLI owns its own
  // approval policy and exposes no knob for us to drive.
  if (!adapter.readComposerOptions) {
    return {
      permissionModes: PROVIDER_MANAGED_PERMISSION_OPTIONS,
      currentPermissionMode: 'native',
    }
  }
  return withSessionInstance(provider, sessionId, () => adapter.readComposerOptions!(sessionId))
}

export async function readViewSessionSlashCommands(
  sessionId: string,
  providerOverride?: AgentProvider,
): Promise<Array<{ command: string; description: string; argumentHint?: string; builtin?: boolean }>> {
  const provider = await resolveProvider(providerOverride)
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readSlashCommands) return []
  return withSessionInstance(provider, sessionId, () => adapter.readSlashCommands!(sessionId))
}

/** For a session that is only looked at. `known`: a provider would have to be started to tell the rest. */
export async function readViewSessionKnownSlashCommands(
  sessionId: string,
  providerOverride?: AgentProvider,
): Promise<{ commands: Awaited<ReturnType<typeof readViewSessionSlashCommands>>; known?: true }> {
  const provider = await resolveProvider(providerOverride)
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readKnownSlashCommands) return { commands: await readViewSessionSlashCommands(sessionId, provider) }
  return withSessionInstance(provider, sessionId, async () => ({ commands: (await adapter.readKnownSlashCommands!(sessionId)) ?? [], known: true }))
}

export async function readViewSessionDiagnostics(
  sessionId: string,
  providerOverride?: AgentProvider,
): Promise<{ sections: SessionDiagnosticSection[]; currentModel: string | null }> {
  const provider = await resolveProvider(providerOverride)
  const adapter = await getSessionAdapter(provider)
  if (!adapter.readDiagnostics) unsupported(provider, 'readDiagnostics')
  return withSessionInstance(provider, sessionId, () => adapter.readDiagnostics!(sessionId))
}
