// The TUI's read path: list sessions, read one session's transcript source,
// read its model + context usage. Local reads route through lib/sessionReads.ts;
// an attached daemon (`--attach`) answers the same three over HTTP.
//
// **Split out of lib/tui/service.ts for memory** (load-bearing). service.ts is
// the TUI's whole entry to the provider layer — turns, prewarm, interrupt,
// worktrees, coordinator runs — so importing it evaluates lib/sessionBackend.ts
// and with it every provider's client, harness, and SDK: ~72MB of physical
// footprint, against ~16MB for the read path's own dependencies.
//
// That is paid twice in the TUI, because tui/opentui/threadingWorker.ts runs in
// a Bun Worker — a separate JS VM with its own copy of whatever it imports —
// and that worker only ever reads. It imports this module rather than
// service.ts so it never materializes the send path at all.
//
// So: **nothing here may import lib/sessionBackend.ts or lib/tui/service.ts.**
// service.ts re-exports these three, so its callers are unaffected.

import type { LiveSubagent } from '../subagentActivity'
import type { SessionMessageWindow } from '../adapters/types'
import {
  compactionSummary,
  followCompaction,
  hasEarlier,
  learnHistory,
  moveHistory,
  withHistory,
  type EarlierHistory,
  type HistoryDirection,
  type HistoryView,
} from '../earlierHistory'
import {
  getClaudeSubagentSummaries,
  listViewEarlierMessages,
  getViewSubagentMessages,
  listViewSessionMessageWindow,
  listViewSessions,
  readViewSessionComposerOptions,
  readViewSessionInfo,
  readViewTranscriptRevision,
  readViewSessionModels,
  readViewSessionSlashCommands,
} from '../sessionReads'
import { rememberSessionInstances } from '../sessionInstances'
import { listViewRunningSessions, readViewRuntimeActivity } from '../sessionActivity'
import { encodeSessionPath, getAttachBaseUrl, isRemoteAttached, providerQuery, remoteJson, remoteValidatedJson } from './remote'
import type { AgentProvider, ContextUsage, ProviderSelection, Session, SessionInfo, SessionMessage, SessionModelInfo, SubagentSummary } from '../types'

const DEFAULT_SESSION_LIMIT = 200
const ATTACHED_BATCH = 8192

export type TuiSessionMetadata = {
  models: SessionModelInfo[]
  currentModel: string | null
  contextUsage: ContextUsage | null
}

/**
 * `providerInstanceId` narrows a provider to one of its instances (a second
 * account, one ACP agent); without it a provider means all of them.
 */
export async function readTuiSessions(provider: ProviderSelection, providerInstanceId?: string, poll = false): Promise<Session[]> {
  const instanceId = provider === 'all' ? undefined : providerInstanceId
  if (isRemoteAttached()) {
    const { sessions } = await remoteJson<{ sessions: Session[] }>(
      `/api/sessions?limit=${DEFAULT_SESSION_LIMIT}&offset=0&includeWorktrees=true&provider=${encodeURIComponent(provider)}${instanceId ? `&providerInstanceId=${encodeURIComponent(instanceId)}` : ''}`,
    )
    return sessions
  }
  return listViewSessions({
    limit: DEFAULT_SESSION_LIMIT,
    offset: 0,
    includeWorktrees: true,
    provider,
    freshness: poll ? 'poll' : 'full',
    ...(instanceId ? { providerInstanceId: instanceId } : { everyInstance: true }),
  })
}

/**
 * A session row says which instance it came from; the reads below name only a
 * provider and an id. Recording the pairing here covers a session the listing
 * has not recorded yet — one just created, or one whose pending id just became
 * a real one.
 */
export function noteTuiSessionInstance(session: Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId'>): void {
  if (session.provider && session.providerInstanceId) {
    rememberSessionInstances(session.provider, [session.sessionId], session.providerInstanceId)
  }
}

// Sessions whose transcript is shown with what compaction replaced. Each isolate
// that reads a transcript asks for it separately, so the main isolate's
// reconcile against persisted rows counts the same messages the reader shows.
const earlierHistoryWanted = new Map<string, HistoryView>()
/** What was read of each session, by cursor: only the stretches its view shows. */
const earlierHistoryRead = new Map<string, Map<string, EarlierHistory>>()
const EARLIER_HISTORY_KEPT = 2
/** The newest stretch of the session last gone back through: a step does not change it, and in a long file it takes longest to read. */
let newestStretch: { key: string; revision: string; window: SessionMessageWindow } | undefined
const earlierKey = (session: Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId'>) =>
  `${session.provider ?? 'claude'}:${session.providerInstanceId ?? ''}:${session.sessionId}`

export const wantedTuiEarlierHistory = (session: Session): HistoryView | undefined => earlierHistoryWanted.get(earlierKey(session))
export function wantTuiEarlierHistory(session: Session, wanted: HistoryView | undefined): void {
  if (wanted) earlierHistoryWanted.set(earlierKey(session), wanted)
  else {
    earlierHistoryWanted.delete(earlierKey(session))
    earlierHistoryRead.delete(earlierKey(session))
  }
}

/** The transcript starts at a compaction. `compacted` is asked last: it may have to read the transcript. */
export function hasUnloadedEarlierHistory(session: Session, compacted: () => boolean): boolean {
  if ((session.provider ?? 'claude') !== 'claude') return false
  const wanted = wantedTuiEarlierHistory(session)
  return wanted ? hasEarlier(wanted) : compacted()
}

async function readEarlierMessages(session: Session, before: string): Promise<EarlierHistory> {
  if (isRemoteAttached()) {
    const target = new URLSearchParams({ before })
    if (session.provider) target.set('provider', session.provider)
    if (session.providerInstanceId) target.set('providerInstanceId', session.providerInstanceId)
    return remoteJson<EarlierHistory>(encodeSessionPath(session.sessionId, `/messages/earlier?${target}`))
  }
  noteTuiSessionInstance(session)
  return listViewEarlierMessages(session.sessionId, before, session.provider)
}

/** Reads what `view` shows and is not held, and holds nothing else. What came before a compaction does not change. */
async function readHistoryView(session: Session, view: HistoryView): Promise<{ view: HistoryView; parts: Map<string, EarlierHistory> }> {
  const key = earlierKey(session)
  const held = earlierHistoryRead.get(key)
  const parts = new Map<string, EarlierHistory>()
  for (let index = view.from; index <= view.to; index++) {
    const cursor = view.cursors[index]!
    const part = held?.get(cursor) ?? (await readEarlierMessages(session, cursor))
    parts.set(cursor, part)
    view = learnHistory(view, index, part.before)
  }
  earlierHistoryRead.delete(key)
  earlierHistoryRead.set(key, parts)
  while (earlierHistoryRead.size > EARLIER_HISTORY_KEPT) earlierHistoryRead.delete(earlierHistoryRead.keys().next().value!)
  return { view, parts }
}

/** Moves what is shown of a session one stretch. Answers the view it left, or undefined where there is nothing that way. */
export async function moveTuiHistory(session: Session, direction: HistoryDirection): Promise<{ view: HistoryView; earlierCount: number } | undefined> {
  const shown = wantedTuiEarlierHistory(session)
  const summary =
    shown?.cursors[0] ??
    compactionSummary(isRemoteAttached() ? (await readTuiSessionDetailSource(session)).rawMessages : (await readNewestStretch(session)).messages)?.uuid
  const next = summary && moveHistory(shown, summary, direction)
  if (!next) return undefined
  const { view, parts } = await readHistoryView(session, next)
  wantTuiEarlierHistory(session, view)
  return { view, earlierCount: [...parts.values()].reduce((count, part) => count + part.messages.length, 0) }
}

async function readNewestStretch(session: Session): Promise<SessionMessageWindow> {
  noteTuiSessionInstance(session)
  const key = earlierKey(session)
  // Asked before the read: a turn that writes in between makes the next read look again.
  const revision = await readViewTranscriptRevision(session.sessionId, session.provider ?? 'claude', session.providerInstanceId).catch(() => null)
  if (revision && newestStretch?.key === key && newestStretch.revision === revision) return newestStretch.window
  const window = await listViewSessionMessageWindow(
    session.sessionId,
    { limit: Number.MAX_SAFE_INTEGER, offset: 0 },
    session.provider,
    session.providerInstanceId,
  )
  newestStretch = revision && !window.provisional ? { key, revision, window } : undefined
  return window
}

/** The tail with the stretches this session shows put in front of it. */
async function withTuiEarlierHistory(session: Session, tail: SessionMessage[]): Promise<SessionMessage[]> {
  const summary = compactionSummary(tail)?.uuid
  const wanted = wantedTuiEarlierHistory(session)
  if (!summary || !wanted) return tail
  const { view, parts } = await readHistoryView(session, followCompaction(wanted, summary))
  // A move made meanwhile has the last word.
  if (wantedTuiEarlierHistory(session) === wanted) earlierHistoryWanted.set(earlierKey(session), view)
  return withHistory(view, (cursor) => parts.get(cursor)?.messages, tail)
}

// Held alongside a delivery token, never alongside another copy of the messages.
export type HistoryValidation = {
  daemon: string
  path: string
  etag: string
  externalWriter?: boolean
}

type HistoryPoll = { validation?: HistoryValidation; raw?: SessionMessage[]; diffsMayFollow?: boolean }

// Use provider order, including repeated prompts. Overlap one message so a
// daemon can reject a cursor invalidated by a rewind or compaction. Never
// publish a partial read as a shorter replacement for the current transcript.
async function attachedHistory(session: Session, target: URLSearchParams, tailLimit?: number, poll?: HistoryPoll) {
  const query = new URLSearchParams(target)
  query.set('limit', String(tailLimit ?? ATTACHED_BATCH))
  query.set(tailLimit ? 'tail' : 'all', '1')
  const daemon = getAttachBaseUrl()
  const pathAt = (offset: number) => {
    query.set('offset', String(offset))
    return encodeSessionPath(session.sessionId, `/messages?${query}`)
  }
  if (tailLimit) return { window: await remoteJson<SessionMessageWindow>(pathAt(0)) }

  const path = pathAt(0) + '&history=1'
  const cached = poll?.validation?.daemon === daemon && poll?.validation?.path === path ? poll : undefined
  for (let attempt = 0; attempt < 2; attempt++) {
    const prior = attempt === 0 ? cached : undefined
    query.delete('expectUuid')
    const response = poll
      ? await remoteValidatedJson<SessionMessageWindow>(path, prior?.validation?.etag, !!prior?.raw)
      : { value: await remoteJson<SessionMessageWindow>(pathAt(0)), etag: null }
    if (!response) return null
    const first = response.value
    if (first.offset) {
      // Only a matching daemon checkpoint may authorize prefix reuse.
      if (!response.etag || !prior?.raw || !Number.isSafeInteger(first.offset) || first.offset < 0 || first.offset > prior.raw.length) continue
      const joined = prior.raw.slice(0, first.offset)
      for (const row of first.messages) joined.push(row)
      first.messages = joined
      first.offset = 0
    }
    // Older daemons can return a bare message list without window metadata.
    if (first.total === undefined && !first.offset) return { window: first }
    const { messages, total } = first
    if (first.offset || !Number.isSafeInteger(total) || messages.length > total) break
    // Fix the requested length at the first response. A busy session may
    // keep appending faster than a client can fetch pages.
    let etag = response.etag
    while (messages.length < total) {
      const last = messages.at(-1)
      if (!last) throw new Error('Empty initial history page')
      const offset = messages.length - 1
      query.set('expectUuid', last.uuid)
      // A mixed snapshot must never become a validator for future polls.
      // Compare the daemon version on every continuation, even when the
      // overlap UUID is unchanged. Older servers retain ordinary paging.
      let next: SessionMessageWindow
      if (etag) {
        const page = await remoteValidatedJson<SessionMessageWindow>(pathAt(offset) + '&history=1')
        if (!page) break
        if (page.etag !== etag) etag = null
        next = page.value
      } else next = await remoteJson<SessionMessageWindow>(pathAt(offset))
      if (!next || next.replace || next.offset !== offset || next.total === undefined || next.total < total || next.messages[0]?.uuid !== last.uuid) break
      if (next.messages.length < 2) throw new Error('History page did not advance')
      first.externalWriter ||= next.externalWriter
      messages[offset] = next.messages[0]!
      for (let i = 1; i < next.messages.length && messages.length < total; i++) messages.push(next.messages[i]!)
    }
    if (messages.length === total) {
      const validation = daemon && etag ? { daemon, path, etag, externalWriter: first.externalWriter } : undefined
      return { window: first, validation }
    }
  }
  throw new Error('Session history changed during retrieval')
}

type DetailSource = {
  validation?: HistoryValidation
  info: SessionInfo | null
  rawMessages: SessionMessage[]
  externalWriter?: boolean
  provisional?: boolean
}
/**
 * Claude reports no model for a session, but its transcript names the model behind every reply.
 * Without it each session opened asked for the model separately, and was told there was none.
 */
export function withTranscriptModel(info: SessionInfo | null, messages: readonly SessionMessage[] | undefined): SessionInfo | null {
  if (!info || info.currentModel || (info.provider ?? 'claude') !== 'claude') return info
  const reply = messages?.findLast(
    (message) => message.type === 'assistant' && !message.parent_tool_use_id && !!(message.message as { model?: string } | undefined)?.model,
  )
  const model = (reply?.message as { model?: string } | undefined)?.model
  return model ? { ...info, currentModel: model } : info
}

/** What a read of this session's transcript would be of, or null when only reading it can tell. */
export async function readTuiTranscriptRevision(session: Session): Promise<string | null> {
  if (isRemoteAttached() || earlierHistoryWanted.has(earlierKey(session))) return null
  noteTuiSessionInstance(session)
  return readViewTranscriptRevision(session.sessionId, session.provider ?? 'claude', session.providerInstanceId).catch(() => null)
}

/** The session's own record, for a transcript that did not have to be read. */
export async function readTuiSessionInfo(session: Session, currentModel: string | null | undefined): Promise<SessionInfo | null> {
  const info = await readViewSessionInfo(session.sessionId, session.provider, session.providerInstanceId)
  return info && currentModel && !info.currentModel ? { ...info, currentModel } : info
}

type UnchangedSource = { rawMessages: null; info: SessionInfo | null; externalWriter?: boolean }
export function readTuiSessionDetailSource(session: Session, tailLimit?: number | { diffsMayFollow: true }): Promise<DetailSource>
export function readTuiSessionDetailSource(session: Session, poll: HistoryPoll): Promise<DetailSource | UnchangedSource>
export async function readTuiSessionDetailSource(session: Session, mode?: number | HistoryPoll): Promise<DetailSource | UnchangedSource> {
  const tailLimit = typeof mode === 'number' ? mode : undefined
  const poll = typeof mode === 'object' && !earlierHistoryWanted.has(earlierKey(session)) ? mode : undefined
  if (isRemoteAttached()) {
    const target = new URLSearchParams()
    if (session.provider) target.set('provider', session.provider)
    if (session.providerInstanceId) target.set('providerInstanceId', session.providerInstanceId)
    const [infoResult, windowResult] = await Promise.all([
      remoteJson<{ info: SessionInfo | null }>(encodeSessionPath(session.sessionId, `?${target}`)).catch(() => ({ info: null })),
      attachedHistory(session, target, tailLimit, poll),
    ])
    if (!windowResult) return { info: withTranscriptModel(infoResult.info, poll?.raw), rawMessages: null, externalWriter: poll?.validation?.externalWriter }
    const { window, validation } = windowResult
    const messages = await withTuiEarlierHistory(session, window.messages)
    return {
      info: withTranscriptModel(infoResult.info, messages),
      rawMessages: messages,
      externalWriter: window.externalWriter,
      validation: earlierHistoryWanted.has(earlierKey(session)) ? undefined : validation,
    }
  }
  noteTuiSessionInstance(session)
  const [info, window] = await Promise.all([
    readViewSessionInfo(session.sessionId, session.provider, session.providerInstanceId),
    !tailLimit && wantedTuiEarlierHistory(session)
      ? readNewestStretch(session)
      : listViewSessionMessageWindow(
          session.sessionId,
          // The local adapter already reads all messages. Take one consistent
          // snapshot instead of re-reading the provider for every page.
          { limit: tailLimit ?? Number.MAX_SAFE_INTEGER, offset: 0, tail: !!tailLimit, diffsMayFollow: typeof mode === 'object' && mode.diffsMayFollow },
          session.provider,
          session.providerInstanceId,
        ),
  ])

  const messages = await withTuiEarlierHistory(session, window.messages)
  return {
    info: withTranscriptModel(info, messages),
    rawMessages: messages,
    externalWriter: window.externalWriter,
    provisional: window.provisional,
  }
}

export async function readTuiSessionMetadata(session: Session): Promise<TuiSessionMetadata> {
  if (isRemoteAttached()) {
    return remoteJson<TuiSessionMetadata>(encodeSessionPath(session.sessionId, `/models${providerQuery(session.provider)}`))
  }
  noteTuiSessionInstance(session)
  return readViewSessionModels(session.sessionId, session.provider)
}

// ── Live-turn registry ───────────────────────────────────────────────────────
//
// Polled from boot every few seconds, so it must not touch the send path: doing
// so loaded ~56MB within seconds of startup in a TUI that may only ever read.
// lib/sessionActivity.ts answers it from the runtime registry alone.

export type TuiRuntimeActivity = ReturnType<typeof readViewRuntimeActivity>

/**
 * Sessions with a live turn, each with whatever provider-native prompts or
 * permissions that turn is blocked on. The TUI and its backend share one
 * process, so this registry read is synchronous and authoritative for live-turn
 * reattach and cross-session attention.
 */
export async function readTuiRunningSessions(): Promise<ReturnType<typeof listViewRunningSessions>> {
  if (isRemoteAttached()) {
    const { running } = await remoteJson<{ running: ReturnType<typeof listViewRunningSessions> }>('/api/sessions/running')
    return running
  }
  return listViewRunningSessions()
}

export async function readTuiRuntimeActivityState(): Promise<TuiRuntimeActivity> {
  if (isRemoteAttached()) return remoteJson<TuiRuntimeActivity>('/api/sessions/running')
  return readViewRuntimeActivity()
}

/** Sub-agents at work, as an attached daemon reads them. One from before this reading answers without them. */
export async function readRemoteWorkingSubagents(session: Session): Promise<LiveSubagent[]> {
  const query = new URLSearchParams({ working: '1', provider: session.provider ?? 'claude' })
  if (session.providerInstanceId) query.set('providerInstanceId', session.providerInstanceId)
  return (await remoteJson<{ working?: LiveSubagent[] }>(encodeSessionPath(session.sessionId, `/subagents?${query}`))).working ?? []
}

/** Subagents a provider records inside a session rather than as sessions of their own. */
export async function readTuiSubagentSummaries(sessionId: string, provider?: AgentProvider, providerInstanceId?: string): Promise<SubagentSummary[]> {
  if (isRemoteAttached()) {
    const { subagents } = await remoteJson<{ subagents?: SubagentSummary[] }>(
      encodeSessionPath(
        sessionId,
        `/subagents${providerQuery(provider)}${providerInstanceId ? `${provider ? '&' : '?'}providerInstanceId=${encodeURIComponent(providerInstanceId)}` : ''}`,
      ),
    )
    return subagents ?? []
  }
  return getClaudeSubagentSummaries(sessionId, provider, providerInstanceId)
}

export async function readTuiSlashCommands(sessionId: string, provider?: AgentProvider): Promise<Awaited<ReturnType<typeof readViewSessionSlashCommands>>> {
  if (isRemoteAttached()) {
    const { commands } = await remoteJson<{ commands: Awaited<ReturnType<typeof readViewSessionSlashCommands>> }>(
      encodeSessionPath(sessionId, `/commands${providerQuery(provider)}`),
    )
    return commands
  }
  return readViewSessionSlashCommands(sessionId, provider)
}

export async function readTuiComposerOptions(sessionId: string, provider?: AgentProvider): Promise<Awaited<ReturnType<typeof readViewSessionComposerOptions>>> {
  if (isRemoteAttached()) {
    return remoteJson(encodeSessionPath(sessionId, `/composer${providerQuery(provider)}`))
  }
  return readViewSessionComposerOptions(sessionId, provider)
}

/** Nested captured transcripts use the provider adapter; never interpret agent IDs as session IDs. */
export async function readTuiSubagentMessages(session: Session, agentId: string): Promise<SessionMessage[]> {
  if (isRemoteAttached()) {
    const query = new URLSearchParams()
    if (session.provider) query.set('provider', session.provider)
    if (session.providerInstanceId) query.set('providerInstanceId', session.providerInstanceId)
    const response = await remoteJson<{ messages: SessionMessage[] }>(
      encodeSessionPath(session.sessionId, `/subagents/${encodeURIComponent(agentId)}/messages?${query}`),
    )
    return response.messages
  }
  return getViewSubagentMessages(session.sessionId, agentId, session.provider, session.providerInstanceId)
}
