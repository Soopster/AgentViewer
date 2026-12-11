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

import { compactionSummary, withEarlierHistory } from '../earlierHistory'
import {
  getClaudeSubagentSummaries,
  listViewEarlierMessages,
  getViewSubagentMessages,
  listViewSessionMessageWindow,
  listViewSessions,
  readViewSessionComposerOptions,
  readViewSessionInfo,
  readViewSessionModels,
  readViewSessionSlashCommands,
} from '../sessionReads'
import { rememberSessionInstances } from '../sessionInstances'
import { listViewRunningSessions, readViewRuntimeActivity } from '../sessionActivity'
import { encodeSessionPath, isRemoteAttached, providerQuery, remoteJson } from './remote'
import type {
  AgentProvider,
  ContextUsage,
  ProviderSelection,
  Session,
  SessionInfo,
  SessionMessage,
  SessionModelInfo,
  SubagentSummary,
} from '../types'

const DEFAULT_SESSION_LIMIT = 200
const CLAUDE_MESSAGE_LIMIT = 2000
const TOOL_HEAVY_PROVIDER_MESSAGE_LIMIT = 2000

export type TuiSessionMetadata = {
  models: SessionModelInfo[]
  currentModel: string | null
  contextUsage: ContextUsage | null
}

/**
 * `providerInstanceId` narrows a provider to one of its instances (a second
 * account, one ACP agent); without it a provider means all of them.
 */
export async function readTuiSessions(provider: ProviderSelection, providerInstanceId?: string): Promise<Session[]> {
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
const earlierHistoryWanted = new Set<string>()
const earlierHistoryRead = new Map<string, { summary: string; messages: SessionMessage[] }>()
const EARLIER_HISTORY_KEPT = 4
const earlierKey = (session: Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId'>) =>
  `${session.provider ?? 'claude'}:${session.providerInstanceId ?? ''}:${session.sessionId}`

export function wantTuiEarlierHistory(session: Session, wanted = true): void {
  if (wanted) earlierHistoryWanted.add(earlierKey(session))
  else { earlierHistoryWanted.delete(earlierKey(session)); earlierHistoryRead.delete(earlierKey(session)) }
}

async function readEarlierMessages(session: Session): Promise<SessionMessage[]> {
  if (isRemoteAttached()) {
    const target = new URLSearchParams()
    if (session.provider) target.set('provider', session.provider)
    if (session.providerInstanceId) target.set('providerInstanceId', session.providerInstanceId)
    return (await remoteJson<{ messages: SessionMessage[] }>(encodeSessionPath(session.sessionId, `/messages/earlier?${target}`))).messages
  }
  noteTuiSessionInstance(session)
  return listViewEarlierMessages(session.sessionId, session.provider)
}

/** The tail with everything before the newest compaction put in front of it. */
async function withTuiEarlierHistory(session: Session, tail: SessionMessage[]): Promise<{ messages: SessionMessage[]; earlierCount: number }> {
  const key = earlierKey(session)
  const summary = compactionSummary(tail)?.uuid
  if (!summary || !earlierHistoryWanted.has(key)) return { messages: tail, earlierCount: 0 }
  // What came before a compaction does not change, so it is read once per
  // compaction; the poll that follows only re-reads the tail.
  let read = earlierHistoryRead.get(key)
  if (read?.summary !== summary) {
    read = { summary, messages: await readEarlierMessages(session) }
    earlierHistoryRead.delete(key)
    earlierHistoryRead.set(key, read)
    while (earlierHistoryRead.size > EARLIER_HISTORY_KEPT) earlierHistoryRead.delete(earlierHistoryRead.keys().next().value!)
  }
  const messages = withEarlierHistory(read.messages, tail)
  return { messages, earlierCount: messages.length - tail.length }
}

export async function readTuiSessionDetailSource(session: Session): Promise<{
  info: SessionInfo | null
  rawMessages: SessionMessage[]
  externalWriter?: boolean
  earlierCount?: number
}> {
  const messageLimit = session.provider === 'claude'
    ? CLAUDE_MESSAGE_LIMIT
    : TOOL_HEAVY_PROVIDER_MESSAGE_LIMIT
  if (isRemoteAttached()) {
    const target = new URLSearchParams()
    if (session.provider) target.set('provider', session.provider)
    if (session.providerInstanceId) target.set('providerInstanceId', session.providerInstanceId)
    const messageQuery = new URLSearchParams(target)
    messageQuery.set('limit', String(messageLimit))
    messageQuery.set('offset', '0')
    messageQuery.set('tail', '1')
    const [infoResult, windowResult] = await Promise.all([
      remoteJson<{ info: SessionInfo | null }>(encodeSessionPath(session.sessionId, `?${target}`))
        .catch(() => ({ info: null })),
      remoteJson<{ messages: SessionMessage[]; externalWriter?: boolean }>(
        encodeSessionPath(
          session.sessionId,
          `/messages?${messageQuery}`,
        ),
      ),
    ])
    const { messages, earlierCount } = await withTuiEarlierHistory(session, windowResult.messages)
    return { info: infoResult.info, rawMessages: messages, externalWriter: windowResult.externalWriter, earlierCount }
  }
  noteTuiSessionInstance(session)
  const [info, window] = await Promise.all([
    readViewSessionInfo(session.sessionId, session.provider),
    listViewSessionMessageWindow(
      session.sessionId,
      { limit: messageLimit, offset: 0, tail: true },
      session.provider,
    ),
  ])

  const { messages, earlierCount } = await withTuiEarlierHistory(session, window.messages)
  return {
    info,
    rawMessages: messages,
    externalWriter: window.externalWriter,
    earlierCount,
  }
}

export async function readTuiSessionMetadata(session: Session): Promise<TuiSessionMetadata> {
  if (isRemoteAttached()) {
    return remoteJson<TuiSessionMetadata>(
      encodeSessionPath(session.sessionId, `/models${providerQuery(session.provider)}`),
    )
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

/** Subagents a provider records inside a session rather than as sessions of their own. */
export async function readTuiSubagentSummaries(sessionId: string, provider?: AgentProvider, providerInstanceId?: string): Promise<SubagentSummary[]> {
  if (isRemoteAttached()) {
    const { subagents } = await remoteJson<{ subagents?: SubagentSummary[] }>(encodeSessionPath(sessionId, `/subagents${providerQuery(provider)}${providerInstanceId ? `${provider ? '&' : '?'}providerInstanceId=${encodeURIComponent(providerInstanceId)}` : ''}`))
    return subagents ?? []
  }
  return getClaudeSubagentSummaries(sessionId, provider, providerInstanceId)
}

export async function readTuiSlashCommands(
  sessionId: string,
  provider?: AgentProvider,
): Promise<Awaited<ReturnType<typeof readViewSessionSlashCommands>>> {
  if (isRemoteAttached()) {
    const { commands } = await remoteJson<{ commands: Awaited<ReturnType<typeof readViewSessionSlashCommands>> }>(
      encodeSessionPath(sessionId, `/commands${providerQuery(provider)}`),
    )
    return commands
  }
  return readViewSessionSlashCommands(sessionId, provider)
}

export async function readTuiComposerOptions(
  sessionId: string,
  provider?: AgentProvider,
): Promise<Awaited<ReturnType<typeof readViewSessionComposerOptions>>> {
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
    const response = await remoteJson<{ messages: SessionMessage[] }>(encodeSessionPath(session.sessionId, `/subagents/${encodeURIComponent(agentId)}/messages?${query}`))
    return response.messages
  }
  return getViewSubagentMessages(session.sessionId, agentId, session.provider, session.providerInstanceId)
}
