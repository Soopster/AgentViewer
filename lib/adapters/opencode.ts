// OpenCode, over its HTTP SDK plus a directory-scoped event bus
// (lib/opencodeHarness.ts). Two things distinguish it from the other
// providers:
//
//  - Almost every "diagnostic" read is project-scoped rather than
//    session-scoped, so those go through the harness cache: repeatedly opening
//    a panel or typing in the composer must not refire config/agent/command
//    lookups that are identical for every session under one directory.
//  - Subagents are *real child sessions* (the `task` tool's task_id is a
//    sessionId), so a subagent transcript is an ordinary session read rather
//    than a nested fold the way Claude's is.

import {
  getOpenCodeProjectDiagnostics,
  getOpenCodeSessionSnapshot,
  ensureOpenCodeEventsStarted,
  getOpenCodeTranscriptCacheVersion,
} from '../opencodeHarness'
import { readSessionCompaction } from '../sessionCompaction'
import { selectedOpenCodeSessionModel } from '../opencodeModels'
import { getOpenCodeClient } from '../opencodeClient'
import { getOpenCodeV2Client } from '../opencodeClient'
import {
  latestOpenCodeModelValue,
  firstOpenCodePrompt,
  mapOpenCodeDiagnosticsToSections,
  mapOpenCodeContextUsage,
  mapOpenCodeMessagesToSessionMessages,
  mapOpenCodeModelsToSessionModels,
  mapOpenCodeSessionToInfo,
  mapOpenCodeSessionToSession,
  openCodeMessagesSignature,
} from '../opencodeMapper'
import { getOpenCodeStoredTag, getOpenCodeStoredTagsForSessions, setOpenCodeStoredTag } from '../opencodeTags'
import {
  OPENCODE_OPTIONS,
  OPENCODE_TRANSCRIPT_EVENT_CACHE_MAX_AGE_MS,
  forgetOpenCodeTranscriptVerification,
  getOpenCodeSession,
  getOpenCodeSessionMessages,
  readOpenCodeRevertMessageId,
  openCodeData,
  openCodeDirectoryQuery,
  readAtOpenCodeSessionLocation,
  readOpenCodeTranscriptVerification,
  touchOpenCodeTranscriptVerification,
} from '../opencodeSessions'
import { readMappedMessagesCache, writeMappedMessagesCache } from '../mappedMessagesCache'
import { PROVIDER_MANAGED_PERMISSION_OPTIONS, sortMessagesChronologically, withOriginKind } from './shared'
import type {
  Agent as OpenCodeAgent,
  Message as OpenCodeMessage,
  Part as OpenCodePart,
  Session as OpenCodeSession,
} from '@opencode-ai/sdk'
import type { SessionComposerAgentOption } from '../types'
import type { SessionAdapter } from './types'

type OpenCodeMessageBundle = { info: OpenCodeMessage; parts: OpenCodePart[] }

function agentOption(agent: OpenCodeAgent): SessionComposerAgentOption {
  const metadata = agent as OpenCodeAgent & { hidden?: boolean; native?: boolean }
  return {
    value: agent.name,
    label: agent.name,
    description: agent.description ?? undefined,
    mode: agent.mode,
    native: metadata.native ?? agent.builtIn,
  }
}

function isAgentHidden(agent: OpenCodeAgent): boolean {
  return (agent as OpenCodeAgent & { hidden?: boolean }).hidden === true
}

function lastUserAgent(messages: OpenCodeMessageBundle[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const info = messages[i]?.info
    if (info?.role === 'user' && typeof info.agent === 'string' && info.agent.trim()) {
      return info.agent
    }
  }
  return null
}

export const opencodeAdapter: SessionAdapter = {
  provider: 'opencode',

  async readSubagentSummaries(sessionId) {
    const parent = await getOpenCodeSession(sessionId)
    const client = await getOpenCodeClient()
    const query = openCodeDirectoryQuery(parent)
    const [childrenResult, statusesResult] = await Promise.all([
      client.session.children({ ...OPENCODE_OPTIONS, path: { id: sessionId }, query }),
      client.session.status({ ...OPENCODE_OPTIONS, query }).catch(() => undefined),
    ])
    const statuses = statusesResult ? openCodeData<Record<string, { type: string }>>(statusesResult) : {}
    return openCodeData<OpenCodeSession[]>(childrenResult).map(child => ({
      agentId: child.id,
      taskDescription: child.title,
      provider: 'opencode',
      status: statuses[child.id]?.type,
      transcriptAvailable: true,
      messageCount: 0,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
    }))
  },

  async listSessions({ dir, limit, offset }) {
    const client = await getOpenCodeV2Client()
    // The compatibility client bundled at the package root still omits the
    // server's `limit` field from its generated type and silently leaves us at
    // OpenCode's 100-session default. The v2 client describes the current
    // endpoint accurately, so request exactly the prefix needed for local
    // pagination instead of fetching too little or an unbounded history.
    const response = await client.session.list({
      ...(dir ? { directory: dir } : {}),
      limit: Math.max(1, limit + offset),
    }, OPENCODE_OPTIONS)
    const sessions = openCodeData<OpenCodeSession[]>(response as unknown as { data: OpenCodeSession[] })
    const tags = await getOpenCodeStoredTagsForSessions(sessions.map((session) => session.id))
    const mapped = sessions.map((session) => mapOpenCodeSessionToSession(session, tags[session.id] ?? null))
    // The SDK paginates from the directory prefix, not from our offset.
    return mapped.slice(offset, offset + limit)
  },

  async readSessionInfo(sessionId) {
    const [session, messages, tag] = await Promise.all([
      getOpenCodeSession(sessionId),
      getOpenCodeSessionMessages(sessionId),
      getOpenCodeStoredTag(sessionId),
    ])
    return mapOpenCodeSessionToInfo(
      session,
      tag,
      firstOpenCodePrompt(messages),
      selectedOpenCodeSessionModel(session) ?? latestOpenCodeModelValue(messages) ?? undefined,
    )
  },

  async setTitle(sessionId, title) {
    const client = await getOpenCodeClient()
    await client.session.update({
      ...OPENCODE_OPTIONS,
      path: { id: sessionId },
      body: { title: title ?? undefined },
    })
  },

  async setTag(sessionId, tag) {
    await setOpenCodeStoredTag(sessionId, tag)
  },

  async deleteSession(sessionId) {
    const client = await getOpenCodeClient()
    await client.session.delete({
      ...OPENCODE_OPTIONS,
      path: { id: sessionId },
    })
  },

  async readAllMessages(sessionId) {
    ensureOpenCodeEventsStarted()
    const cacheKey = `opencode:${sessionId}`
    const versionBeforeFetch = getOpenCodeTranscriptCacheVersion(sessionId)
    const verified = readOpenCodeTranscriptVerification(sessionId)
    if (
      versionBeforeFetch
      && verified?.version === versionBeforeFetch
      && Date.now() - verified.at < OPENCODE_TRANSCRIPT_EVENT_CACHE_MAX_AGE_MS
    ) {
      const cached = readMappedMessagesCache(cacheKey, verified.signature)
      if (cached) return { messages: cached }
    }
    const [stored, revertedFrom] = await Promise.all([
      getOpenCodeSessionMessages(sessionId),
      readOpenCodeRevertMessageId(sessionId),
    ])
    // A staged revert hides its message and everything after it (see
    // readOpenCodeRevertMessageId); the cut changes the mutable-tail
    // signature below, so undo and redo both invalidate the mapped cache.
    const revertIndex = revertedFrom ? stored.findIndex((bundle) => bundle.info.id === revertedFrom) : -1
    const raw = revertIndex >= 0 ? stored.slice(0, revertIndex) : stored
    // OpenCode mutates the current assistant bundle in place while streaming:
    // IDs and array lengths stay constant as text grows and tool states advance.
    // Fingerprint that mutable tail so polling cannot return a stale mapped
    // transcript, while avoiding a full-history hash for large sessions.
    const signature = openCodeMessagesSignature(raw)
    const cached = readMappedMessagesCache(cacheKey, signature)
    const messages = cached
      ?? writeMappedMessagesCache(cacheKey, signature, sortMessagesChronologically(mapOpenCodeMessagesToSessionMessages(raw)))
    const versionAfterFetch = getOpenCodeTranscriptCacheVersion(sessionId)
    // Only trust an event version that stayed stable across the SDK read. If an
    // event raced the fetch, leave the verification absent so the next read
    // checks OpenCode again instead of blessing a potentially older snapshot.
    if (versionBeforeFetch && versionAfterFetch === versionBeforeFetch) {
      touchOpenCodeTranscriptVerification(sessionId, versionAfterFetch, signature)
    } else {
      forgetOpenCodeTranscriptVerification(sessionId)
    }
    return { messages }
  },

  async readSubagentMessages(sessionId, agentId) {
    // OpenCode subagents (spawned by the `task` tool) are real child sessions:
    // task_id === child sessionId. Fetch and map the child transcript so the
    // parent's task card can render the inner conversation inline.
    const child = await getOpenCodeSession(agentId).catch(() => null)
    if (!child || child.parentID !== sessionId) return []
    const raw = await getOpenCodeSessionMessages(agentId).catch(() => [] as OpenCodeMessageBundle[])
    if (raw.length === 0) return []
    const mapped = sortMessagesChronologically(mapOpenCodeMessagesToSessionMessages(raw))
    return withOriginKind(mapped, `subagent:${agentId}`)
  },

  async readProviderModels(cwd) {
    const response = await (await getOpenCodeClient()).config.providers({ ...OPENCODE_OPTIONS, query: cwd ? { directory: cwd } : undefined })
    return mapOpenCodeModelsToSessionModels(openCodeData(response))
  },

  async readModels(sessionId) {
    const client = await getOpenCodeClient()
    const session = await getOpenCodeSession(sessionId)
    const [configResponse, messages] = await Promise.all([
      readAtOpenCodeSessionLocation(session, (query) => client.config.providers({ ...OPENCODE_OPTIONS, query })),
      getOpenCodeSessionMessages(sessionId),
    ])
    const models = mapOpenCodeModelsToSessionModels(openCodeData(configResponse))
    const currentModel = selectedOpenCodeSessionModel(session) ?? latestOpenCodeModelValue(messages)
    const lastAssistant = messages.findLast(entry => entry.info.role === 'assistant')?.info
    const contextUsage = mapOpenCodeContextUsage(lastAssistant, models.find(model => model.value === currentModel)?.contextWindowTokens ?? 0)
    return {
      models,
      currentModel,
      contextUsage: contextUsage?.model === currentModel ? contextUsage : null,
    }
  },

  async readComposerOptions(sessionId) {
    try {
      const session = await getOpenCodeSession(sessionId)
      const selectedAgent = (session as OpenCodeSession & { openCode2Agent?: string }).openCode2Agent
      const authoritativeAgent = typeof selectedAgent === 'string' && selectedAgent.trim() ? selectedAgent : null
      const [project, messages] = await Promise.all([
        readAtOpenCodeSessionLocation(session, (query) => getOpenCodeProjectDiagnostics(query?.directory)),
        authoritativeAgent ? Promise.resolve([] as OpenCodeMessageBundle[])
          : getOpenCodeSessionMessages(sessionId).catch(() => [] as OpenCodeMessageBundle[]),
      ])
      const selectableAgents = project.agents
        .filter((agent) => !isAgentHidden(agent) && agent.mode !== 'subagent')
        .map(agentOption)
      const mentionAgents = project.agents
        .filter((agent) => !isAgentHidden(agent) && agent.mode !== 'primary')
        .map(agentOption)
      const currentAgent = authoritativeAgent
        ?? lastUserAgent(messages)
        ?? selectableAgents.find((agent) => agent.value === 'build')?.value
        ?? selectableAgents[0]?.value
        ?? null
      return {
        agents: selectableAgents,
        mentionAgents,
        currentAgent,
        permissionModes: PROVIDER_MANAGED_PERMISSION_OPTIONS,
        currentPermissionMode: 'native',
      }
    } catch {
      // A cold or restarting OpenCode server shouldn't blank the composer —
      // fall back to the provider-managed defaults every other provider gets.
      return {
        agents: [],
        mentionAgents: [],
        currentAgent: null,
        permissionModes: PROVIDER_MANAGED_PERMISSION_OPTIONS,
        currentPermissionMode: 'native',
      }
    }
  },

  async readSlashCommands(sessionId) {
    try {
      const session = await getOpenCodeSession(sessionId).catch(() => null)
      // Routed through the harness cache — every keystroke in the
      // composer was previously firing a fresh command.list HTTP call.
      const project = await readAtOpenCodeSessionLocation(session, (query) => getOpenCodeProjectDiagnostics(query?.directory))
      return project.commands.map((command) => ({
        command: command.name.startsWith('/') ? command.name : `/${command.name}`,
        description: command.description ?? '',
      }))
    } catch {
      return []
    }
  },

  async readDiagnostics(sessionId) {
    const client = await getOpenCodeClient()
    const session = await getOpenCodeSession(sessionId)
    const query = openCodeDirectoryQuery(session)
    // Project-level config (providers/commands/agents/lsp/formatters/mcp)
    // is identical across every session under the same directory, so route
    // those reads through the harness cache. The remaining session-specific
    // calls fan out as before.
    const [project, messages, children] = await Promise.all([
      readAtOpenCodeSessionLocation(session, (location) => getOpenCodeProjectDiagnostics(location?.directory)),
      getOpenCodeSessionMessages(sessionId),
      client.session.children({
        ...OPENCODE_OPTIONS,
        path: { id: sessionId },
        query,
      }).catch(() => ({ data: [] as OpenCodeSession[] })),
    ])

    const latestUsage = messages.findLast(message => mapOpenCodeContextUsage(message.info) !== null)?.info
    const model = latestUsage?.role === 'assistant'
      ? project.providers.providers.find(provider => provider.id === latestUsage.providerID)?.models[latestUsage.modelID]
      : undefined
    const context = mapOpenCodeContextUsage(latestUsage, model?.limit?.context)
    const compaction = readSessionCompaction('opencode', sessionId)
    const nativeStatus = getOpenCodeSessionSnapshot(sessionId)?.status
    return {
      currentModel: selectedOpenCodeSessionModel(session) ?? latestOpenCodeModelValue(messages),
      sections: [{
        id: 'context', title: 'CONTEXT',
        items: context ? [`${context.totalTokens.toLocaleString()}${context.maxTokens > 0 ? ` / ${context.maxTokens.toLocaleString()}` : ''} tokens`] : ['Context usage unavailable'],
        compaction: { ...compaction, busy: compaction.busy || !!(nativeStatus && nativeStatus.type !== 'idle') },
      }, ...mapOpenCodeDiagnosticsToSections({
        providers: project.providers,
        commands: project.commands,
        agents: project.agents,
        lsp: project.lsp,
        formatters: project.formatters,
        mcp: project.mcp,
        children: openCodeData<OpenCodeSession[]>(children),
        currentSession: session,
      })],
    }
  },
}
