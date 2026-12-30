import { searchMentionProviders } from '../../../../lib/plugins/mentionProviders'
import type { LiveSubagentSession } from '../../../../lib/subagentActivity'
import { sameJson } from '../perf'
import { readTuiWorkingSubagentsAsync } from '../../sessionDetailWorkerClient'
import type { AgentProvider } from '../../../../lib/types'
import { listComposerTerminals, terminalHandle } from '../../terminalPrompt'
import type { ComposerSessions } from '../../../../lib/composerSessions'
/** @jsxImportSource @opentui/react */
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import React from 'react'
import { type RefObject } from 'react'
import { type TextareaRenderable } from '@opentui/core'
import { type SendAttachment } from '../../../../lib/types'
import { type ComposerPromptPart } from '../types'
import { keepEmpty } from '../collections'
import { type MutableRefObject } from 'react'
import { type Timeout } from '@opentui/core'
import { removeComposerQueueItem } from '../../../../lib/composerAttachments'
import { type SendState } from '../../../../lib/types'
import { type QueuedComposerSend } from '../types'
import { type WorkspaceContextValue } from '../../workspaceContext'
import { type TuiPluginCapture } from '../../shell/pluginTypes'
import { peekTuiClaudePlanLimits, readTuiClaudePlanLimits } from '../../../../lib/tui/service'
import { type ClaudePlanLimits } from '../../../../lib/claudePlanLimits'
import { type Session } from '../../../../lib/types'
import { frecencyPrefix, readFrecencyScores } from '../../../../lib/tuiFrecency'
import { filterComposerMentionFilesAsync } from '../../composerMentionWorkerClient'
import { type SessionComposerAgentOption } from '../../../../lib/types'
import { listProjectFiles } from '../../../../lib/projectFiles'
import { runGitCommand } from '../../../../lib/gitNodeProvider'
import { type TuiMentionResult } from '../types'
import { prewarmTuiSession } from '../../../../lib/tui/service'
import { composerAffordancesNeedRuntime, shouldPrewarmTuiRuntime } from '../../sessionPrewarm'
import { type SlashCommandSuggestion } from '../../../../lib/slashCommands'
import { type readViewSessionComposerOptions } from '../../../../lib/sessionBackend'
import { resolve } from 'node:path'
import { type TuiEffort } from '../types'
import { COMPOSER_AFFORDANCES_TTL_MS } from '../timing'
import { peekGitSummaryCached, readGitSummaryCached } from '../../gitSummaryCache'
import { type GitSummary } from '../../../../lib/gitProvider'
import { gitPollMs } from '../behavior'

export type ComposerPreferredTargetEffectContext = {
  composerPreferredTargetKey: string | null
  selectedSessionKey: string | null
  composerActive: boolean
  composerPreparingTargetKey: string | null
  newSessionModalOpen: boolean
  worktreeModalOpen: boolean
  setComposerPreferredTargetKey: React.Dispatch<React.SetStateAction<string | null>>
}

export function runComposerPreferredTargetEffect(ctx: ComposerPreferredTargetEffectContext) {
  const {
    composerPreferredTargetKey,
    selectedSessionKey,
    composerActive,
    composerPreparingTargetKey,
    newSessionModalOpen,
    worktreeModalOpen,
    setComposerPreferredTargetKey,
  } = ctx
  if (
    composerPreferredTargetKey !== null &&
    (selectedSessionKey !== composerPreferredTargetKey ||
      (!composerActive && composerPreparingTargetKey !== composerPreferredTargetKey && !newSessionModalOpen && !worktreeModalOpen))
  ) {
    setComposerPreferredTargetKey(null)
  }
}

export type DraftRestoreEffectContext = {
  composerTargetSessionIdentity: string | null
  composerDraftStorageKeyRef: React.RefObject<string | null>
  composerTextareaRef: React.RefObject<TextareaRenderable | null>
  composerDraftRef: React.RefObject<string>
  writeWorkspaceDraft: (key: string, text: string) => void
  writeWorkspaceDraftParts: (key: string, parts: unknown[]) => void
  composerPromptPartsRef: React.RefObject<ComposerPromptPart[]>
  setComposerMentionAttachments: React.Dispatch<React.SetStateAction<SendAttachment[]>>
  readWorkspaceDraft: (key: string) => string
  readWorkspaceDraftParts: (key: string) => unknown[]
  setComposerPromptParts: React.Dispatch<React.SetStateAction<ComposerPromptPart[]>>
  setComposerDraft: (action: React.SetStateAction<string>) => void
  restoreComposerPromptPartExtmarks: (parts: ComposerPromptPart[], text: string) => void
}

export function runDraftRestoreEffect(ctx: DraftRestoreEffectContext) {
  const {
    composerTargetSessionIdentity,
    composerDraftStorageKeyRef,
    composerTextareaRef,
    composerDraftRef,
    writeWorkspaceDraft,
    writeWorkspaceDraftParts,
    composerPromptPartsRef,
    setComposerMentionAttachments,
    readWorkspaceDraft,
    readWorkspaceDraftParts,
    setComposerPromptParts,
    setComposerDraft,
    restoreComposerPromptPartExtmarks,
  } = ctx
  if (!composerTargetSessionIdentity) return
  const key = composerTargetSessionIdentity
  const previousKey = composerDraftStorageKeyRef.current
  if (previousKey && previousKey !== key) {
    const outgoingDraft = composerTextareaRef.current?.plainText ?? composerDraftRef.current
    writeWorkspaceDraft(previousKey, outgoingDraft)
    writeWorkspaceDraftParts(previousKey, composerPromptPartsRef.current)
    // Attachments are not persisted, so clear them rather than leaking them
    // into a different session's composer.
    setComposerMentionAttachments(keepEmpty)
    composerTextareaRef.current?.extmarks.clear()
  }
  composerDraftStorageKeyRef.current = key
  const saved = readWorkspaceDraft(key)
  // The content behind the draft's placeholders, restored with it: text
  // alone brought back "[Pasted ~200 lines]" with nothing behind it.
  const savedParts = (readWorkspaceDraftParts(key) as ComposerPromptPart[]).filter(
    (part) => part && typeof part.marker === 'string' && saved.includes(part.marker),
  )
  composerPromptPartsRef.current = savedParts
  setComposerPromptParts((current) => (current.length === 0 && savedParts.length === 0 ? current : savedParts))
  if (saved !== composerDraftRef.current) {
    composerDraftRef.current = saved
    setComposerDraft(saved)
    composerTextareaRef.current?.setText(saved)
  }
  if (savedParts.length > 0) restoreComposerPromptPartExtmarks(savedParts, saved)
}

export type QueuedSendDrainEffectContext = {
  activeQueuedComposerSends: QueuedComposerSend[]
  runningRegistryReady: boolean
  composerSendState: SendState
  composerAbortRef: React.MutableRefObject<AbortController | null>
  composerRetryTimerRef: React.MutableRefObject<NodeJS.Timeout | null>
  reattachedRunning: boolean
  composerTargetTurnKnownRunning: boolean
  queuedComposerSendsRef: React.RefObject<QueuedComposerSend[]>
  commitQueuedComposerSends: (next: QueuedComposerSend[]) => void
  sendComposerMessage: (
    draftOverride?: string,
    attachmentsOverride?: SendAttachment[],
    isRetry?: boolean,
    promptPartsOverride?: ComposerPromptPart[],
    retryTurnRequestId?: string,
  ) => Promise<void>
}

export function runQueuedSendDrainEffect(ctx: QueuedSendDrainEffectContext) {
  const {
    activeQueuedComposerSends,
    runningRegistryReady,
    composerSendState,
    composerAbortRef,
    composerRetryTimerRef,
    reattachedRunning,
    composerTargetTurnKnownRunning,
    queuedComposerSendsRef,
    commitQueuedComposerSends,
    sendComposerMessage,
  } = ctx
  if (activeQueuedComposerSends.length === 0) return
  if (!runningRegistryReady) return
  if (composerSendState !== 'idle' || composerAbortRef.current || composerRetryTimerRef.current) return
  // A turn we reattached to is still running server-side — flushing now
  // would start a second concurrent turn. The registry poll clears the flag
  // when the turn ends.
  if (reattachedRunning || composerTargetTurnKnownRunning) return
  const next = activeQueuedComposerSends[0]!
  const remaining = removeComposerQueueItem(queuedComposerSendsRef.current, next.id)
  // Persist dequeue before provider I/O so a process crash cannot replay a
  // prompt that may already have reached a tool-capable agent.
  commitQueuedComposerSends(remaining)
  void sendComposerMessage(next.text, next.attachments, false, next.promptParts)
}

export type ComposerDraftPersistEffectContext = {
  composerTextareaRef: React.RefObject<TextareaRenderable | null>
  composerDraftRef: React.RefObject<string>
  composerDraftStorageKeyRef: React.RefObject<string | null>
  writeWorkspaceDraft: (key: string, text: string) => void
  writeWorkspaceDraftParts: (key: string, parts: unknown[]) => void
  composerPromptPartsRef: React.RefObject<ComposerPromptPart[]>
  setComposerDraft: (action: React.SetStateAction<string>) => void
  surfacePluginKeyCaptureRef: React.RefObject<TuiPluginCapture>
  windowSurfaceCaptureRef: React.RefObject<Map<string, boolean | 'input' | 'terminal' | 'none'>>
  composerSessions: ComposerSessions
  workspaceContext: WorkspaceContextValue
}

export function runComposerDraftPersistEffect(ctx: ComposerDraftPersistEffectContext) {
  const {
    composerTextareaRef,
    composerDraftRef,
    composerDraftStorageKeyRef,
    writeWorkspaceDraft,
    writeWorkspaceDraftParts,
    composerPromptPartsRef,
    setComposerDraft,
    surfacePluginKeyCaptureRef,
    windowSurfaceCaptureRef,
    composerSessions,
    workspaceContext,
  } = ctx
  const capture = () => {
    const text = composerTextareaRef.current?.plainText ?? composerDraftRef.current
    if (composerDraftStorageKeyRef.current) {
      writeWorkspaceDraft(composerDraftStorageKeyRef.current, text)
      writeWorkspaceDraftParts(composerDraftStorageKeyRef.current, composerPromptPartsRef.current)
    }
    setComposerDraft(text)
  }
  const leave = () => {
    // SpacesController already captured every flusher. Its publish schedules
    // one async save containing both the draft and the new active workspace.
    // A shell gives the keys back on leaving; a view's own text input keeps its claim.
    if (typeof surfacePluginKeyCaptureRef.current === 'string') surfacePluginKeyCaptureRef.current = false
    windowSurfaceCaptureRef.current.clear()
    for (const key of composerSessions.keys()) {
      composerSessions.peekRef<AbortController | null>(key, 'composerAbortRef')?.current?.abort()
      composerSessions.set(key, 'composerSendState', 'idle', 'idle')
    }
  }
  workspaceContext.runtime.flushers.add(capture)
  workspaceContext.runtime.beforeLeave = leave
  return () => {
    workspaceContext.runtime.flushers.delete(capture)
    if (workspaceContext.runtime.beforeLeave === leave) workspaceContext.runtime.beforeLeave = null
  }
}

export type PlanLimitsEffectContext = {
  composerTargetSession: Session | null
  setComposerPlanLimits: React.Dispatch<React.SetStateAction<ClaudePlanLimits | null>>
  composerActive: boolean
  turnRunningForComposer: boolean
}

export function runPlanLimitsEffect(ctx: PlanLimitsEffectContext) {
  const { composerTargetSession, setComposerPlanLimits, composerActive, turnRunningForComposer } = ctx
  const target = composerTargetSession
  if (!target || target.provider !== 'claude') {
    setComposerPlanLimits(null)
    return
  }
  setComposerPlanLimits(peekTuiClaudePlanLimits(target))
  if (!composerActive || turnRunningForComposer) return
  let cancelled = false
  void readTuiClaudePlanLimits(target)
    .then((limits) => {
      if (!cancelled && limits) setComposerPlanLimits(limits)
    })
    .catch(() => {})
  return () => {
    cancelled = true
  }
}

const EXTERNAL_SUBAGENTS_POLL_MS = 4_000
const EXTERNAL_SUBAGENTS_IDLE_POLL_MS = 15_000

/** Follows the agents of a chat another program runs, while a view shows them. */
export function runExternalSubagentsEffect({
  session,
  setExternalSubagents,
}: {
  session: Session | null
  setExternalSubagents: React.Dispatch<React.SetStateAction<LiveSubagentSession[]>>
}) {
  if (!session || (session.provider ?? 'claude') !== 'claude') return
  const { sessionId, providerInstanceId } = session
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const read = async () => {
    const agents = await readTuiWorkingSubagentsAsync(session).catch(() => [])
    if (stopped) return
    const next: LiveSubagentSession[] = agents.length
      ? [{ sessionId, provider: 'claude', ...(providerInstanceId ? { providerInstanceId } : {}), agents, external: true }]
      : []
    setExternalSubagents((previous) => (sameJson(previous, next) ? previous : next))
    timer = setTimeout(
      () => {
        void read()
      },
      agents.length ? EXTERNAL_SUBAGENTS_POLL_MS : EXTERNAL_SUBAGENTS_IDLE_POLL_MS,
    )
  }
  void read()
  return () => {
    stopped = true
    clearTimeout(timer)
    setExternalSubagents((previous) => (previous.length ? [] : previous))
  }
}

export type ComposerMentionSearchEffectContext = {
  composerMention: { start: number; query: string } | null
  setComposerMentionResults: React.Dispatch<React.SetStateAction<TuiMentionResult[]>>
  composerMentionProvider: AgentProvider
  composerMentionAgents: SessionComposerAgentOption[]
  composerMentionCwd: string | null
  setComposerMentionIndex: React.Dispatch<React.SetStateAction<number>>
  /** Only a prompt's leading `@words` address terminals, so only there are they offered. */
  mentionAddressesTerminals?: boolean
}

export function runComposerMentionSearchEffect(ctx: ComposerMentionSearchEffectContext) {
  const {
    composerMention,
    setComposerMentionResults,
    composerMentionProvider,
    composerMentionAgents,
    composerMentionCwd,
    setComposerMentionIndex,
    mentionAddressesTerminals,
  } = ctx
  if (!composerMention) {
    setComposerMentionResults(keepEmpty)
    return
  }
  const query = composerMention.query.toLowerCase()
  const agentMatches: TuiMentionResult[] =
    composerMentionProvider === 'opencode'
      ? composerMentionAgents
          .filter((agent) => {
            if (!query) return true
            return (
              agent.value.toLowerCase().includes(query) ||
              agent.label.toLowerCase().includes(query) ||
              (agent.description?.toLowerCase().includes(query) ?? false)
            )
          })
          .slice(0, 8)
          .map((agent) => ({
            kind: 'agent' as const,
            name: agent.value,
            description: agent.description,
            mode: agent.mode,
          }))
      : []
  const cwd = composerMentionCwd
  let cancelled = false
  const pluginMatches = () => searchMentionProviders(composerMention.query)
  const terminalMatches = async (): Promise<TuiMentionResult[]> => {
    if (!mentionAddressesTerminals) return []
    const terminals = await listComposerTerminals()
    const entries = terminals.map((terminal) => ({ terminal, handle: terminalHandle(terminal.name) }))
    const matches = entries.filter(
      ({ terminal, handle }) => !query || handle.includes(query) || terminal.id.toLowerCase().startsWith(query) || (terminal.agent ?? '').includes(query),
    )
    const all = !query || 'all'.startsWith(query) ? [{ kind: 'terminal' as const, name: 'all', handle: 'all', detail: 'every terminal running an agent' }] : []
    return [
      ...matches.map(({ terminal, handle }) => ({
        kind: 'terminal' as const,
        name: terminal.name,
        handle,
        detail: [terminal.agent, terminal.agentState].filter(Boolean).join(' · ') || 'terminal',
      })),
      ...all,
    ].slice(0, 8)
  }
  const files = async (): Promise<TuiMentionResult[]> => {
    if (!cwd) return []
    const all = await listProjectFiles(cwd, runGitCommand)
    if (cancelled) return []
    // Rank in the worker before applying the 12-file cap, including for a bare @.
    const matches = await filterComposerMentionFilesAsync(all, composerMention.query, 12, Object.fromEntries(readFrecencyScores()), frecencyPrefix(cwd))
    return matches.map((entry) => ({ kind: 'file', ...entry }))
  }
  const search = async () => {
    // Independent sources can finish in any order. Publish once, in menu order,
    // and recheck the query lifetime after all asynchronous work has settled.
    const [terminals, plugin, fileMatches] = await Promise.all([terminalMatches().catch(() => []), pluginMatches(), files().catch(() => [])])
    if (cancelled) return
    if (!cwd && !terminals.length && !plugin.length) return
    setComposerMentionResults([...terminals, ...agentMatches, ...plugin, ...fileMatches])
    setComposerMentionIndex(0)
  }
  if (!cwd) {
    setComposerMentionResults(agentMatches)
    setComposerMentionIndex(0)
    void search()
    return () => {
      cancelled = true
    }
  }
  const handle = setTimeout(() => {
    void search()
  }, 60)
  return () => {
    cancelled = true
    clearTimeout(handle)
  }
}

export type ComposerPrewarmEffectContext = {
  transcriptSession: Session | null
  committedSessionKey: string | null
  sessionsByKeyRef: React.RefObject<Map<string, Session>>
  composerEngaged: boolean
  composerAffordancesCacheRef: React.RefObject<
    Map<string, { commands: SlashCommandSuggestion[]; options: Awaited<ReturnType<typeof readViewSessionComposerOptions>>; ts: number }>
  >
  composerPrewarmInFlightRef: React.RefObject<Set<string>>
  tuiModelOverride: Record<string, string>
  tuiEffort: TuiEffort
  fetchComposerAffordances: (target: Session, key: string) => Promise<void>
}

export function runComposerPrewarmEffect(ctx: ComposerPrewarmEffectContext) {
  const {
    transcriptSession,
    committedSessionKey,
    sessionsByKeyRef,
    composerEngaged,
    composerAffordancesCacheRef,
    composerPrewarmInFlightRef,
    tuiModelOverride,
    tuiEffort,
    fetchComposerAffordances,
  } = ctx
  const target = transcriptSession
  if (!target || !committedSessionKey) return
  const fullSession = sessionsByKeyRef.current.get(committedSessionKey)
  const isPending = fullSession?.isPending === true
  if (!shouldPrewarmTuiRuntime(target.provider, isPending, composerEngaged)) return
  const needsAffordances =
    !isPending &&
    (() => {
      const cached = composerAffordancesCacheRef.current.get(committedSessionKey)
      return !cached || Date.now() - cached.ts >= COMPOSER_AFFORDANCES_TTL_MS
    })()
  let cancelled = false
  const prewarm = composerPrewarmInFlightRef.current.has(committedSessionKey)
    ? Promise.resolve()
    : (() => {
        composerPrewarmInFlightRef.current.add(committedSessionKey)
        return prewarmTuiSession(
          { ...target, cwd: fullSession?.cwd },
          {
            model: tuiModelOverride[committedSessionKey] || undefined,
            effort: tuiEffort === 'auto' ? undefined : tuiEffort,
            isPending,
          },
        )
          .catch(() => {
            /* best-effort: the send pays the usual cold cost */
          })
          .finally(() => {
            composerPrewarmInFlightRef.current.delete(committedSessionKey)
          })
      })()
  if (needsAffordances) {
    void prewarm.then(() => {
      if (!cancelled) void fetchComposerAffordances(target, committedSessionKey)
    })
  }
  return () => {
    cancelled = true
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}

export type ComposerAffordancesClearEffectContext = {
  transcriptSession: Session | null
  committedSessionKey: string | null
  clearComposerAffordances: () => void
  composerAffordancesCacheRef: React.RefObject<
    Map<string, { commands: SlashCommandSuggestion[]; options: Awaited<ReturnType<typeof readViewSessionComposerOptions>>; ts: number }>
  >
  applyComposerAffordances: (
    target: Session,
    commands: SlashCommandSuggestion[],
    composerOptions: Awaited<ReturnType<typeof readViewSessionComposerOptions>>,
  ) => void
  fetchComposerAffordances: (target: Session, key: string) => Promise<void>
}

export function runComposerAffordancesClearEffect(ctx: ComposerAffordancesClearEffectContext) {
  const { transcriptSession, committedSessionKey, clearComposerAffordances, composerAffordancesCacheRef, applyComposerAffordances, fetchComposerAffordances } =
    ctx
  const target = transcriptSession
  if (!target || !committedSessionKey) {
    clearComposerAffordances()
    return
  }
  const cached = composerAffordancesCacheRef.current.get(committedSessionKey)
  if (cached && Date.now() - cached.ts < COMPOSER_AFFORDANCES_TTL_MS) {
    applyComposerAffordances(target, cached.commands, cached.options)
    return
  }
  // Don't let the previous session's commands/agents linger while (or
  // whether) this session's fetch runs.
  clearComposerAffordances()
  // The prewarm effect reads these once the composer is in use.
  if (composerAffordancesNeedRuntime(target.provider)) return
  void fetchComposerAffordances(target, committedSessionKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps
}

export type ComposerGitSummaryEffectContext = {
  composerWorkingDirectory: string | null
  setComposerGitSummary: React.Dispatch<React.SetStateAction<GitSummary | null>>
}

export function runComposerGitSummaryEffect(ctx: ComposerGitSummaryEffectContext) {
  const { composerWorkingDirectory, setComposerGitSummary } = ctx
  if (!composerWorkingDirectory) {
    setComposerGitSummary(null)
    return
  }

  let cancelled = false
  let timer: ReturnType<typeof setTimeout> | null = null
  // Only clear the indicator when this cwd has nothing cached. Blanking it on
  // every switch made the branch flicker off and back on when moving between
  // two sessions in the same repository.
  setComposerGitSummary(peekGitSummaryCached(composerWorkingDirectory))
  // Each poll is three `git` processes, one of them a full `status -u`; at a
  // fixed 5s an idle TUI spawned them all day, and they were a fifth of its
  // idle samples. An unchanged answer doubles the wait (to
  // COMPOSER_GIT_SUMMARY_IDLE_POLL_MS); any change — a turn editing files —
  // snaps it back, so the indicator is current exactly when it is moving.
  let delay = gitPollMs()
  let lastSignature: string | null = null
  // The first read takes an answer up to one poll old: a workspace switch remounts this effect, and
  // re-reading on every mount spawned three `git`s per switch (slow to create on Windows).
  const refresh = async (force: boolean) => {
    const summary = await readGitSummaryCached(composerWorkingDirectory, force ? { force } : { maxAgeMs: gitPollMs() })
    if (cancelled) return
    setComposerGitSummary(summary)
    const signature = JSON.stringify(summary)
    delay = signature === lastSignature ? Math.min(delay * 2, gitPollMs() * 6) : gitPollMs()
    lastSignature = signature
    timer = setTimeout(() => {
      void refresh(true)
    }, delay)
  }
  void refresh(false)
  return () => {
    cancelled = true
    if (timer) clearTimeout(timer)
  }
}
