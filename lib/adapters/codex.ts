// Codex, driven through the `codex app-server` JSON-RPC protocol
// (lib/codexClient.ts). Two Codex quirks shape almost everything here:
//
//  - A thread must be resumed before sending a turn. Reads stay passive:
//    resuming just for a model badge changes its activity timestamp.
//  - Only one client may hold a thread's rollout writer lock. When another
//    Codex client (the CLI, an editor extension) holds it, a fresh read is
//    impossible — so the transcript falls back to the last mapped snapshot and
//    flags itself `externalWriter` for the UI to say so, rather than
//    pretending the session is empty.
//
// Codex cannot delete threads, so deleteSession is absent and
// CODEX_CAPABILITIES.deleteSession is false; registry.ts asserts that pair.

import { createCodexThreadList } from '../codexThreadList'
import { compactStableFingerprint } from '../compactFingerprint'
import { readCodexReasoningMetadata } from '../codexReasoningStore'
import { readCodexTurnUsage } from '../codexTurnUsageStore'
import { getCodexClient } from '../codexClient'
import type { CodexModelListResponse } from '../codexProtocol'
import { getCodexProjectDiagnostics } from '../codexHarness'
import { withTimeout } from '../withTimeout'
import { codexActivityUpdatedAt } from '../codexResumeTouch'
import { currentProviderInstanceId } from '../providerInstances'
import { PROVIDER_MODEL_DISCOVERY_TIMEOUT_MS } from '../providerWarmup'
import {
  currentCodexModelValue,
  mapCodexDiagnosticsToSections,
  mapCodexModelsToSessionModels,
  mapCodexThreadToMessages,
  mapCodexThreadToSession,
  mapCodexThreadToSessionInfo,
} from '../codexMapper'
import { getCodexStoredTag, getCodexStoredTagsForSessions, setCodexStoredTag } from '../codexTags'
import {
  codexThreadActivityAt,
  knownCodexThreadModel,
  readCodexThreadModel,
  isCodexActiveWriterError,
  isCodexMissingRolloutError,
  pendingCodexSessionInfo,
  readCodexThread,
  readCodexThreadWithFullTurns,
} from '../codexThreads'
import { readLatestMappedMessagesCache, readMappedMessagesCache, writeMappedMessagesCache } from '../mappedMessagesCache'
import { CODEX_PERMISSION_MODE_OPTIONS } from './shared'
import type { ThreadSourceKind, Thread as CodexThread } from '../codex-schema/v2'
import type { SessionAdapter } from './types'

// A resume this app made is not activity: report the thread's last turn while
// `updatedAt` is still the bump that resume left (lib/codexResumeTouch.ts).
function withCodexActivityTime<T extends { lastModified?: number }>(thread: CodexThread, session: T): T {
  const activity = codexActivityUpdatedAt(`${currentProviderInstanceId('codex')}:${thread.id}`, thread)
  return activity === thread.updatedAt ? session : { ...session, lastModified: activity * 1000 }
}

const SESSION_LIST_SOURCE_KINDS: ThreadSourceKind[] = [
  'cli',
  'vscode',
  'exec',
  'appServer',
  'subAgentThreadSpawn',
  'unknown',
]

const MODEL_LIST_TTL_MS = 30_000
const modelLists = new WeakMap<ReturnType<typeof getCodexClient>, {
  response: Promise<CodexModelListResponse>
  expiresAt?: number
}>()

function readCodexModelList(): Promise<CodexModelListResponse> {
  const client = getCodexClient()
  const cached = modelLists.get(client)
  if (cached && (cached.expiresAt === undefined || cached.expiresAt > Date.now())) return cached.response
  const entry = {
    response: withTimeout(client.request('model/list', {}), PROVIDER_MODEL_DISCOVERY_TIMEOUT_MS, 'Codex model list'),
    expiresAt: undefined as number | undefined,
  }
  modelLists.set(client, entry)
  void entry.response.then(
    () => { entry.expiresAt = Date.now() + MODEL_LIST_TTL_MS },
    () => { if (modelLists.get(client) === entry) modelLists.delete(client) },
  )
  return entry.response
}

const listCodexThreads = createCodexThreadList(async params =>
  (await getCodexClient().request('thread/list', { ...params, sourceKinds: SESSION_LIST_SOURCE_KINDS })).data)

export const codexAdapter: SessionAdapter = {
  provider: 'codex',

  // Child agents are durable sessions, not transcript-local sidebar entries.
  async readSubagentSummaries() { return [] },
  // A sub-agent is a thread of its own. `thread/read` reports it without
  // loading it; a resume would boot its MCP servers and take its writer lock.
  async readSubagentMessages(_sessionId, agentId) {
    return mapCodexThreadToMessages(await readCodexThreadWithFullTurns(agentId), await readCodexReasoningMetadata(agentId), await readCodexTurnUsage(agentId))
  },

  async listSessions({ limit, offset, dir }) {
    const request = async (params: { limit: number; useStateDbOnly?: boolean; cwd?: string }) =>
      (await getCodexClient().request('thread/list', { ...params, sourceKinds: SESSION_LIST_SOURCE_KINDS })).data
    // A folder filter matches paths exactly, and the index may spell them
    // differently, so a scoped listing always scans.
    const threads = dir
      ? await request({ limit: limit + offset, cwd: dir })
      : await listCodexThreads(currentProviderInstanceId('codex'), limit + offset)
    const page = threads.slice(offset, offset + limit)
    const tags = await getCodexStoredTagsForSessions(page.map((thread) => thread.id))
    return page.map((thread) => withCodexActivityTime(thread, mapCodexThreadToSession(thread, tags[thread.id] ?? null)))
  },

  async readSessionInfo(sessionId) {
    const tag = await getCodexStoredTag(sessionId)
    let thread: CodexThread | null = null
    // A thread that isn't materialized yet, or one another client is writing,
    // is a normal state during a first turn — surface the pending placeholder
    // rather than failing the whole session view.
    try {
      thread = await readCodexThread(sessionId, false)
    } catch (err) {
      if (!isCodexMissingRolloutError(err) && !isCodexActiveWriterError(err)) throw err
    }
    if (!thread) return pendingCodexSessionInfo(sessionId, tag)
    // No resume here: this runs for every read, prefetches included, and a
    // resume loads the thread and its MCP servers (see readCodexThreadModel).
    // readModels learns the model when a session is actually opened.
    return withCodexActivityTime(thread, mapCodexThreadToSessionInfo(thread, tag, thread.model ?? knownCodexThreadModel(sessionId, codexThreadActivityAt(thread))))
  },

  async setTitle(sessionId, title) {
    await getCodexClient().request('thread/name/set', { threadId: sessionId, name: title ?? '' })
  },

  async setTag(sessionId, tag) {
    await setCodexStoredTag(sessionId, tag)
  },

  async readAllMessages(sessionId) {
    let thread: CodexThread
    try {
      thread = await readCodexThreadWithFullTurns(sessionId)
    } catch (err) {
      if (isCodexMissingRolloutError(err)) return { messages: [], externalWriter: false }
      if (isCodexActiveWriterError(err)) {
        return { messages: readLatestMappedMessagesCache(`codex:${sessionId}`) ?? [], externalWriter: true }
      }
      throw err
    }
    const turns = thread.turns
    // ThreadStatus is a discriminated union; TurnError is an object — both
    // need flat keys for cache fingerprinting or they'd stringify to "[object
    // Object]" and miss invalidations.
    const threadStatusKey = thread.status.type === 'active'
      ? `active:${thread.status.activeFlags.join(',')}`
      : thread.status.type
    // Codex may update an earlier assistant item after a tool-heavy turn has
    // already appended later tool/result items. Fingerprint the whole turn
    // sequence so those in-place item updates invalidate the mapped transcript.
    const turnsSignature = compactStableFingerprint(turns)
    const signature = [
      thread.updatedAt,
      threadStatusKey,
      turns.length,
      turnsSignature,
    ].join(':')
    const [reasoningMetadata, turnUsage] = await Promise.all([readCodexReasoningMetadata(sessionId), readCodexTurnUsage(sessionId)])
    const reasoningSignature = `${signature}:${compactStableFingerprint(JSON.stringify(reasoningMetadata))}:${compactStableFingerprint(JSON.stringify(turnUsage))}`
    const cached = readMappedMessagesCache(`codex:${sessionId}`, reasoningSignature)
    if (cached) return { messages: cached, externalWriter: false }
    // thread/turns/list(sortDirection: 'asc') plus each Turn.items array is the
    // Codex archive's authoritative order. Do not timestamp-sort it: many items
    // only have the turn-level fallback timestamp while user items can have a
    // later UUID-derived timestamp, which moved the prompt behind its reply.
    const messages = mapCodexThreadToMessages(thread, reasoningMetadata, turnUsage)
    return { messages: writeMappedMessagesCache(`codex:${sessionId}`, reasoningSignature, messages), externalWriter: false }
  },

  async readProviderModels() {
    const response = await readCodexModelList()
    return mapCodexModelsToSessionModels(response.data)
  },

  async readModels(sessionId) {
    const [modelsResponse, resume] = await Promise.all([
      readCodexModelList().catch(() => ({ data: [] as CodexModelListResponse['data'] })),
      (async () => {
        // The per-thread model remains fresh without resuming a passive reader.
        const thread = await readCodexThread(sessionId, false).catch(() => null)
        if (thread?.model) return { model: thread.model, unknown: undefined }
        return withTimeout(readCodexThreadModel(sessionId, thread ? codexThreadActivityAt(thread) : undefined),
          8000, 'Codex model metadata').catch(() => null)
      })(),
    ])
    return {
      models: mapCodexModelsToSessionModels(modelsResponse.data),
      // Unknown (not learned, and this isolate may not resume) is reported as
      // null rather than as the default model, which would be a guess.
      currentModel: resume?.unknown ? null : currentCodexModelValue(modelsResponse.data, resume?.model),
      contextUsage: null,
    }
  },

  async readComposerOptions() {
    return {
      permissionModes: CODEX_PERMISSION_MODE_OPTIONS,
      currentPermissionMode: 'auto',
    }
  },

  async readDiagnostics(sessionId) {
    // Per-thread reads stay direct (they're specific to this sessionId),
    // but the four project-wide reads go through the harness cache so
    // repeated opens of the diagnostics panel share one HTTP round-trip.
    const thread = await readCodexThread(sessionId, false)
    const [resume, project] = await Promise.all([
      readCodexThreadModel(sessionId, codexThreadActivityAt(thread)).catch((error) => {
        if (isCodexActiveWriterError(error)) return { model: null }
        throw error
      }),
      getCodexProjectDiagnostics(),
    ])

    return {
      sections: mapCodexDiagnosticsToSections({
        thread,
        currentModel: thread.model ?? resume.model,
        mcpServers: project.mcpServers,
        features: project.features,
        skills: project.skills,
        apps: project.apps,
      }),
      currentModel: thread.model ?? resume.model,
    }
  },
}
