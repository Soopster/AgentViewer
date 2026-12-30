/** @jsxImportSource @opentui/react */
// Sending: turns, their queue, and following the ones already running.
import { useCallback, useEffect, useRef } from 'react'
import { revealedText } from '../timing'
import { useStableEvent } from '../../useStableEvent'
import type { SendAttachment } from '../../../../lib/types'
import type { ComposerPromptPart, RunningRegistryEntry } from '../types'
import { runSendComposerMessage } from '../actions/sendComposerMessage'
import { useCell, useDerived } from '../../cell'
import { matchPluginComposerSlashCommand, pluginComposerSlashInput } from '../../../../lib/plugins/composerSlash'
import {
  parseTerminalAddressing,
  listComposerTerminals,
  readTerminalAgentState,
  terminalAnswerBytes,
  sendTerminalAnswer,
  queueTerminalPrompt,
  sendTerminalPrompt,
  queuedTerminalPromptCount,
  cancelQueuedTerminalPrompts,
  terminalHandle,
  releaseQueuedTerminalPrompts,
} from '../../terminalPrompt'
import { runQueuedSendDrainEffect } from '../effects/composer'
import { runReconcileSelectedRunningRegistry } from '../actions/sessionData'
import { runRunningRegistryEffect } from '../effects/session'
import { selectComposerQueueTarget, removeComposerQueueItem, mergeComposerAttachments, clearComposerQueueTarget } from '../../../../lib/composerAttachments'
import { runThemeFollowEffect } from '../effects/app'
import { sessionKey } from '../sessionList'
import { markStartupReady } from '../../shell/startupReady'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { ComposerModel } from './composer'
import type { ReaderGeometry } from './reader'
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { Later } from './later'

export type ComposerSending = ReturnType<typeof useComposerSending>

export function useComposerSending({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  composer,
  reader,
  views,
  sessionActions,
  creation,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  composer: ComposerModel
  reader: ReaderGeometry
  views: ViewSettings
  sessionActions: SessionActions
  creation: SessionCreation
  later: Later
}) {
  const { selectedSessionKey, composerPaneTargetKey, setComposerPaneTargetKey } = props
  const {
    workspaceContext,
    readWorkspaceDraft,
    writeWorkspaceDraft,
    readWorkspaceDraftParts,
    writeWorkspaceDraftParts,
    renderer,
    provider,
    setProvider,
    providerInstanceId,
    setProviderInstanceId,
    providerInstanceIdRef,
    setProviderInstances,
    setThemeMode,
    setThemeFollowsTerminal,
    setShowBorders,
    themeFollowsTerminalRef,
    themeSlotsRef,
    setDensity,
    setDiffLayout,
    setTranscriptView,
    setTranscriptWidth,
    setFocusMode,
    setStickyHeaders,
    setLightweightWindows,
    setRailVisible,
    setTabsEnabled,
    setTabOrientation,
    setSplitPaneCount,
    setSplitOrientation,
    setSplitReaderShare,
    width,
    height,
    setContextMenu,
    composerPreparingTargetKeyRef,
  } = shell
  const {
    setShowToolCalls,
    setVelocityScrollEnabled,
    setSidebarSort,
    setHideScratch,
    setSidebarWidthPreference,
    setSessions,
    setWaitingSessions,
    setBrumbyAttentionNotes,
    setLiveSubagents,
    setSelectedSessionKey,
    sessionDetail,
    setSessionDetail,
  } = selection
  const {
    loadingSessions,
    setLoadingSessions,
    errorCell,
    setError,
    setFocusedPane,
    routeComposerToBridgeRef,
    routeComposerToIdeRef,
    lastBridgeChatIdRef,
    setBridgeTranscriptEntries,
    setBackgroundPrompts,
    attentionNotifiedRef,
    composerSessions,
    ownsComposerStream,
    setAwaitingPersistedTurn,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    bootstrapped,
    setBootstrapped,
    setContextUsage,
    setComposerActive,
    composerDraft,
    setComposerDraft,
    composerDraftStorageKeyRef,
    setComposerLiveTodos,
    setComposerMention,
    setComposerMentionResults,
    setComposerMentionDismissedStart,
    composerMentionAttachments,
    setComposerMentionAttachments,
    composerPromptParts,
    setComposerPromptParts,
    composerMentionAttachmentsRef,
    composerPromptPartsRef,
    setComposerSlashIndex,
    setComposerSlashDismissed,
    setComposerHistoryOpen,
    setComposerHistoryIndex,
    setComposerLiveSlashCommands,
    composerSendState,
    setComposerSendState,
    setComposerActivitySessionKey,
    setComposerSendStartedAt,
    setInterruptPressActive,
    interruptPressTimeoutRef,
    setPendingPermissions,
    setPermissionOptionIndex,
    reattachedRunning,
    setReattachedRunning,
    reattachedRunningRef,
    reattachedRunningKeyRef,
    reattachMarksRef,
    ownedTurnKeyRef,
    setComposerWaitingSeed,
    setComposerError,
    setComposerLiveText,
    setComposerLiveReasoning,
    setComposerThinkingTokens,
    setLiveTranscriptMessages,
    setLocalCommandOutputs,
    queuedComposerSendsRef,
    runningRegistryReady,
    setRunningRegistryReady,
    commitQueuedComposerSends,
    activeComposerTurnRequestIdRef,
    setSteeredSendNotice,
    steeredEchoCounterRef,
    steeredComposerSendsRef,
    setLivePromptSuggestion,
    setLiveStatus,
    setLiveSubagentText,
    setLiveOutputTokens,
    setLiveToolActivities,
    taskBudgetTokensCell,
    composerEnableWorkflowCell,
    composerFastModeCell,
    tuiEffortCell,
    setTuiPermissionModeByKey,
    tuiPermissionModeByKeyRef,
    tuiAddedDirsByKeyCell,
    tuiCodexModeByKeyCell,
    tuiCopilotModeCell,
    setTuiCopilotMode,
    tuiOpenCodeAgentCell,
    tuiModelOverrideCell,
    setTuiModelOverride,
    setSentHistory,
    setHistoryIndex,
    setDraftBeforeHistory,
    setOpenTabSessions,
    sessionRequestRef,
    sessionDetailCacheRef,
    sessionContextUsageCacheRef,
    composerAbortRef,
    activeComposerSendCleanupRef,
    composerTurnProducedOutputRef,
    composerRetryCountRef,
    composerRetryTimerRef,
    composerInterruptPendingRef,
    composerTextareaRef,
    liveToolIndexesRef,
    liveTranscriptBaselineRef,
    awaitingPersistedTurnRef,
    liveTextFlushTimerRef,
    pendingLiveTextRef,
    pendingLiveReasoningRef,
    liveTextTargetSessionRef,
    selectedSessionKeyRef,
    exitInProgressRef,
    composerDraftRef,
  } = interaction
  const { sessionsByKeyRef, selectedSession } = lifecycle
  const {
    selectedSessionTarget,
    composerTargetSession,
    composerTargetSessionIdentity,
    activeQueuedComposerSends,
    composerTargetTurnKnownRunning,
    composerTargetSessionRef,
    canUseChannelBridge,
    canUseIdeBridge,
    composerPermissionModeCell,
    composerCodexApprovalCell,
    composerCopilotPermissionModeCell,
    composerCopilotContextTierCell,
  } = attention
  const { restoreComposerPromptPartExtmarks, prepareComposerSubmission } = composer
  const { refreshSessions, markSessionRunning, clearSessionRunning, refreshSelectedSessionDetail } = reader
  const { openModelPicker } = views
  const { notifyAttention, recordAttentionTurnDone } = sessionActions
  const { openCreatedSession, runTuiLocalCommand } = creation

  const flushLiveText = useCallback(() => {
    liveTextFlushTimerRef.current = null
    const text = pendingLiveTextRef.current
    const session = liveTextTargetSessionRef.current
    if (!session) return
    setComposerLiveText(revealedText(text))
    setComposerLiveReasoning(pendingLiveReasoningRef.current)
  }, [liveTextFlushTimerRef, pendingLiveTextRef, liveTextTargetSessionRef, pendingLiveReasoningRef, setComposerLiveText, setComposerLiveReasoning])

  const composerViewActions = {
    setComposerDraft,
    setComposerMentionAttachments,
    setComposerPromptParts,
    setComposerMention,
    setComposerMentionResults,
    setComposerMentionDismissedStart,
    setComposerSlashIndex,
    setComposerSlashDismissed,
    setComposerHistoryIndex,
    setComposerHistoryOpen,
    setDraftBeforeHistory,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    setHistoryIndex,
    setPermissionOptionIndex,
    setContextUsage,
    setSessionDetail,
    setTuiCopilotMode,
  }
  const composerViewRefs = {
    textarea: composerTextareaRef,
    storage: composerDraftStorageKeyRef,
    attachments: composerMentionAttachmentsRef,
    parts: composerPromptPartsRef,
  }
  const sendSessionComposerMessage = useStableEvent(
    async (
      draftOverride?: string,
      attachmentsOverride?: SendAttachment[],
      isRetry?: boolean,
      promptPartsOverride?: ComposerPromptPart[],
      retryTurnRequestId?: string,
    ) =>
      runSendComposerMessage(
        {
          composerTargetSessionRef,
          composerTargetSession,
          composerSessions,
          composerViewActions,
          composerViewRefs,
          showNotice: later.showNotice,
          composerDraft,
          prepareComposerSubmission,
          composerMentionAttachments,
          composerPromptParts,
          composerPaneTargetKey,
          composerPreparingTargetKeyRef,
          composerSendState,
          reattachedRunningRef,
          commitQueuedComposerSends,
          queuedComposerSendsRef,
          sendComposerMessage,
          runTuiLocalCommand,
          canUseChannelBridge,
          selectedSessionTarget,
          routeComposerToBridgeRef,
          lastBridgeChatIdRef,
          setBridgeTranscriptEntries,
          canUseIdeBridge,
          routeComposerToIdeRef,
          composerAbortRef,
          composerRetryTimerRef,
          activeComposerTurnRequestIdRef,
          setSteeredSendNotice,
          steeredEchoCounterRef,
          steeredComposerSendsRef,
          setLiveTranscriptMessages,
          composerRetryCountRef,
          composerTurnProducedOutputRef,
          writeWorkspaceDraft,
          activeComposerSendCleanupRef,
          setComposerSendState,
          setComposerSendStartedAt,
          setComposerWaitingSeed,
          setComposerError,
          flushLiveText,
          pendingLiveTextRef,
          pendingLiveReasoningRef,
          liveTextTargetSessionRef,
          liveTextFlushTimerRef,
          setComposerLiveText,
          setComposerLiveReasoning,
          setComposerThinkingTokens,
          setLivePromptSuggestion,
          setLiveStatus,
          setLiveSubagentText,
          setLiveOutputTokens,
          setLiveToolActivities,
          setPendingPermissions,
          markSessionRunning,
          ownedTurnKeyRef,
          setComposerActivitySessionKey,
          selectedSessionKeyRef,
          sessionDetail,
          sessionDetailCacheRef,
          liveTranscriptBaselineRef,
          liveToolIndexesRef,
          setLocalCommandOutputs,
          tuiModelOverride: tuiModelOverrideCell.get(),
          taskBudgetTokens: taskBudgetTokensCell.get(),
          composerEnableWorkflow: composerEnableWorkflowCell.get(),
          composerFastMode: composerFastModeCell.get(),
          tuiOpenCodeAgent: tuiOpenCodeAgentCell.get(),
          tuiEffort: tuiEffortCell.get(),
          tuiCopilotMode: tuiCopilotModeCell.get(),
          composerCopilotContextTier: composerCopilotContextTierCell.get(),
          composerPermissionMode: composerPermissionModeCell.get(),
          composerCopilotPermissionMode: composerCopilotPermissionModeCell.get(),
          tuiAddedDirsByKey: tuiAddedDirsByKeyCell.get(),
          tuiCodexModeByKey: tuiCodexModeByKeyCell.get(),
          composerCodexApproval: composerCodexApprovalCell.get(),
          sessionContextUsageCacheRef,
          tuiPermissionModeByKeyRef,
          setTuiPermissionModeByKey,
          setOpenTabSessions,
          setSessions,
          setComposerPaneTargetKey,
          setSelectedSessionKey,
          setComposerLiveTodos,
          openModelPicker,
          setTuiModelOverride,
          openCreatedSession,
          setComposerLiveSlashCommands,
          reattachedRunningKeyRef,
          setReattachedRunning,
          setSentHistory,
          setInterruptPressActive,
          interruptPressTimeoutRef,
          setAwaitingPersistedTurn,
          refreshSessions,
          provider,
          refreshSelectedSessionDetail,
          renderer,
          composerInterruptPendingRef,
          readWorkspaceDraft,
          writeWorkspaceDraftParts,
          readWorkspaceDraftParts,
          restoreComposerPromptPartExtmarks,
          clearSessionRunning,
          exitInProgressRef,
        },
        draftOverride,
        attachmentsOverride,
        isRetry,
        promptPartsOverride,
        retryTurnRequestId,
      ),
  )
  // The composer's targets are terminals while this is non-empty: the prompt goes
  // to each of those shells instead of a session, and none of the session
  // machinery (turn stream, permissions, queue) is involved.
  type ComposerTerminalTarget = { id: string; name: string }
  const composerTerminalTargetsCell = useCell<ComposerTerminalTarget[]>([]),
    setComposerTerminalTargets = composerTerminalTargetsCell.set
  const sendComposerMessage = useStableEvent(
    async (
      draftOverride?: string,
      attachmentsOverride?: SendAttachment[],
      isRetry?: boolean,
      promptPartsOverride?: ComposerPromptPart[],
      retryTurnRequestId?: string,
    ) => {
      const composerTerminalTargets = composerTerminalTargetsCell.get()
      if (!isRetry && composerTargetSession) {
        const draft = draftOverride ?? composerTextareaRef.current?.plainText ?? composerDraftRef.current
        const localCommand = matchPluginComposerSlashCommand(draft, 'tui', composerTargetSession.provider ?? 'claude')
        if (localCommand) {
          later.runPluginCommand(localCommand, composerTargetSession, pluginComposerSlashInput(localCommand, draft))
          return
        }
      }
      let targets = composerTerminalTargets
      let text = (draftOverride ?? composerDraft).trim()
      // Leading @handles address terminals for this prompt alone, whatever the composer targets.
      if (text.startsWith('@') && !isRetry) {
        const addressed = parseTerminalAddressing(text, await listComposerTerminals())
        if (addressed) {
          targets = addressed.targets
          text = addressed.text
        }
      }
      if (targets.length === 0) return sendSessionComposerMessage(draftOverride, attachmentsOverride, isRetry, promptPartsOverride, retryTurnRequestId)
      const clearDraft = () => {
        setComposerDraft('')
        if (composerDraftStorageKeyRef.current) writeWorkspaceDraft(composerDraftStorageKeyRef.current, '')
      }
      // Each target is judged on its own state: one may be blocked, another working.
      const outcomes = await Promise.all(
        targets.map(async (target): Promise<{ target: ComposerTerminalTarget; ok: boolean; what: string }> => {
          const state = await readTerminalAgentState(target.id)
          if (state === 'blocked') {
            const bytes = terminalAnswerBytes(text)
            if (bytes === null) return { target, ok: false, what: 'is waiting on an answer · 1-9, y or n, or Enter for the default' }
            const answered = await sendTerminalAnswer(target.id, bytes)
            return { target, ok: answered.ok, what: answered.ok ? 'answered' : answered.error }
          }
          if (!text) return { target, ok: false, what: 'nothing to send' }
          if (state === 'working') {
            const position = queueTerminalPrompt(target.id, text, (result) =>
              later.showNotice(result.ok ? 'info' : 'error', result.ok ? `Sent to ${target.name} · it finished its turn` : result.error),
            )
            return { target, ok: true, what: `queued${position > 1 ? ` (${position})` : ''} until idle` }
          }
          const result = await sendTerminalPrompt(target.id, text)
          return { target, ok: result.ok, what: result.ok ? 'sent' : result.error }
        }),
      )
      if (outcomes.some((outcome) => outcome.ok)) clearDraft()
      const summary =
        outcomes.length === 1
          ? `${outcomes[0]!.target.name} ${outcomes[0]!.what}`
          : outcomes.map((outcome) => `${outcome.target.name}: ${outcome.what}`).join(' · ')
      later.showNotice(outcomes.every((outcome) => outcome.ok) ? 'info' : outcomes.some((outcome) => outcome.ok) ? 'info' : 'error', summary)
    },
  )
  later.sendComposerMessage = sendComposerMessage
  const openComposerTargetMenu = useStableEvent(async (point?: { x: number; y: number }) => {
    const composerTerminalTargets = composerTerminalTargetsCell.get()
    const terminals = await listComposerTerminals()
    const glyph = (state: string | null) => (state === 'working' ? '●' : state === 'blocked' ? '▲' : state === 'idle' ? '○' : state === 'done' ? '✓' : ' ')
    const current = composerTerminalTargets
    const at = point ?? { x: Math.max(0, Math.floor(width / 3)), y: Math.max(1, height - 12) }
    const reopen = () => {
      void openComposerTargetMenu(at)
    }
    const queuedCount = current.reduce((total, target) => total + queuedTerminalPromptCount(target.id), 0)
    const items = [
      {
        label: `${current.length === 0 ? '✓' : ' '} A session — the selected one`,
        run: () => {
          cancelQueuedTerminalPrompts()
          setComposerTerminalTargets([])
        },
      },
      ...terminals.map((terminal) => {
        const on = current.some((target) => target.id === terminal.id)
        return {
          label: `${on ? '✓' : ' '} ${glyph(terminal.agentState)} ${terminal.name} @${terminalHandle(terminal.name)}${terminal.agent ? ` · ${terminal.agent}${terminal.agentState ? ` ${terminal.agentState}` : ''}` : ''}`,
          // Picking toggles, so several terminals can be addressed at once.
          run: () => {
            setComposerTerminalTargets((list) =>
              on ? list.filter((target) => target.id !== terminal.id) : [...list, { id: terminal.id, name: terminal.name }],
            )
            setFocusedPane('messages')
            setTimeout(reopen, 0)
          },
        }
      }),
    ]
    if (terminals.length === 0) items.push({ label: '  No terminal is open · o in the Terminal tab starts one', run: () => {} })
    if (queuedCount > 0)
      items.push(
        {
          label: `  Send ${queuedCount} queued now`,
          run: () => {
            for (const target of current) void releaseQueuedTerminalPrompts(target.id)
          },
        },
        {
          label: `  Cancel ${queuedCount} queued`,
          run: () => {
            cancelQueuedTerminalPrompts()
          },
        },
      )
    setContextMenu({ x: at.x, y: at.y, title: current.length > 1 ? `Composer sends to ${current.length} terminals` : 'Composer sends to', items })
  })

  // Flush queued prompt once the active turn lands (CLI-style queueing).
  // Gate on === 'idle' (not !== 'sending'): the prior turn can settle into
  // 'error', and auto-firing a queued follow-up after a failed turn is a
  // surprise-send. On error we clear the queue (see the error branch above),
  // so the only state that reaches here with a queued send is a clean idle.
  useEffect(
    () =>
      runQueuedSendDrainEffect({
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
      }),
    [activeQueuedComposerSends, composerSendState, composerTargetTurnKnownRunning, reattachedRunning, runningRegistryReady, sendComposerMessage],
  )

  // Reattach to turns this composer doesn't own a stream for. In-process the
  // running registry is a cheap synchronous read; remotely attached it's the
  // daemon's /api/sessions/running (same shape). Reconcile sidebar running
  // marks for every live session, flag the selected session as reattached
  // when its turn runs unowned, and re-surface any pending Claude prompts the
  // turn is blocked on (the stream that delivered them is gone after a stream
  // death; answering still resolves them server-side by id).
  const registryPollInFlightRef = useRef(false)
  const runningRegistryByKeyRef = useRef(new Map<string, RunningRegistryEntry>())
  later.runningRegistryByKeyRef = runningRegistryByKeyRef
  const reconcileSelectedRunningRegistry = useCallback(
    (runningByKey: Map<string, RunningRegistryEntry>, ownedKey: string | null) =>
      runReconcileSelectedRunningRegistry(
        {
          selectedSessionKeyRef,
          ownsComposerStream,
          awaitingPersistedTurnRef,
          reattachedRunningKeyRef,
          setReattachedRunning,
          setPendingPermissions,
          sessionsByKeyRef,
        },
        runningByKey,
        ownedKey,
      ),
    [],
  )
  useEffect(
    () =>
      runRunningRegistryEffect({
        registryPollInFlightRef,
        setRunningRegistryReady,
        setWaitingSessions,
        setBrumbyAttentionNotes,
        setLiveSubagents,
        runningRegistryByKeyRef,
        composerAbortRef,
        ownedTurnKeyRef,
        ownsComposerStream,
        reattachMarksRef,
        markSessionRunning,
        clearSessionRunning,
        selectedSessionKeyRef,
        recordAttentionTurnDone,
        setBackgroundPrompts,
        attentionNotifiedRef,
        notifyAttention,
        reconcileSelectedRunningRegistry,
      }),
    [markSessionRunning, clearSessionRunning, reconcileSelectedRunningRegistry],
  )

  useEffect(() => {
    reconcileSelectedRunningRegistry(runningRegistryByKeyRef.current, composerAbortRef.current ? ownedTurnKeyRef.current : null)
  }, [reconcileSelectedRunningRegistry, selectedSessionKey])

  // Pull the most-recently queued message back into the composer to edit it
  // (cancels that one send). Any current draft is preserved by prepending it,
  // mirroring the interrupt-restore ordering. Attachments restore too.
  const popNewestQueuedComposerSend = useStableEvent(() => {
    const targetKey = composerTargetSessionIdentity
    const queue = selectComposerQueueTarget(queuedComposerSendsRef.current, targetKey)
    if (queue.length === 0) return
    const item = queue[queue.length - 1]!
    commitQueuedComposerSends(removeComposerQueueItem(queuedComposerSendsRef.current, item.id))
    const currentDraft = (composerTextareaRef.current?.plainText ?? composerDraft).trim()
    const restored = [currentDraft, item.text].filter(Boolean).join('\n\n')
    const restoredAttachments = mergeComposerAttachments(composerMentionAttachmentsRef.current, item.attachments)
    const restoredParts = [...item.promptParts, ...composerPromptPartsRef.current]
    composerTextareaRef.current?.setText(restored)
    setComposerDraft(restored)
    composerMentionAttachmentsRef.current = restoredAttachments
    composerPromptPartsRef.current = restoredParts
    setComposerMentionAttachments(restoredAttachments)
    setComposerPromptParts(restoredParts)
    restoreComposerPromptPartExtmarks(restoredParts, restored)
    setComposerActive(true)
  })

  // Cancel every queued message at once without firing any of them.
  const clearQueuedComposerSends = useStableEvent(() => {
    const targetKey = composerTargetSessionIdentity
    if (!targetKey || !queuedComposerSendsRef.current.some((entry) => entry.targetKey === targetKey)) return
    commitQueuedComposerSends(clearComposerQueueTarget(queuedComposerSendsRef.current, targetKey))
  })

  useEffect(
    () =>
      runThemeFollowEffect({
        sessionRequestRef,
        showNotice: later.showNotice,
        themeSlotsRef,
        themeFollowsTerminalRef,
        setThemeFollowsTerminal,
        renderer,
        setThemeMode,
        workspaceContext,
        provider,
        providerInstanceId,
        providerInstanceIdRef,
        setProviderInstanceId,
        setProviderInstances,
        setProvider,
        setRailVisible,
        setFocusMode,
        setStickyHeaders,
        setLightweightWindows,
        setShowBorders,
        setDensity,
        setDiffLayout,
        setTranscriptView,
        setTranscriptWidth,
        setTabsEnabled,
        setTabOrientation,
        setSidebarSort,
        setHideScratch,
        setSidebarWidthPreference,
        setShowToolCalls,
        setVelocityScrollEnabled,
        setSplitPaneCount,
        setSplitOrientation,
        setSplitReaderShare,
        setFocusedPane,
        refreshSessions,
        setError,
        setLoadingSessions,
        setBootstrapped,
      }),
    [refreshSessions],
  )

  // Ready once the session list is in and the selected transcript is on screen.
  // The short hold covers the list arriving a commit after loading ends.
  const startupFailed = useDerived([errorCell], () => Boolean(errorCell.get()))
  const startupSettled =
    bootstrapped &&
    !loadingSessions &&
    (startupFailed ||
      !selectedSessionTarget ||
      Boolean(selectedSession?.isPending) ||
      Boolean(sessionDetail?.info && sessionKey(sessionDetail.info) === sessionKey(selectedSessionTarget)))
  useEffect(() => {
    if (!startupSettled) return
    const timer = setTimeout(markStartupReady, 16)
    return () => clearTimeout(timer)
  }, [startupSettled])

  return {
    composerTerminalTargetsCell,
    sendComposerMessage,
    openComposerTargetMenu,
    runningRegistryByKeyRef,
    popNewestQueuedComposerSend,
    clearQueuedComposerSends,
  } as const
}
