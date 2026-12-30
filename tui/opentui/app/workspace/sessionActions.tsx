/** @jsxImportSource @opentui/react */
// Acting on a session: opening its tab, answering what it asks, its permission mode and its worktree.
import { useStableEvent } from '../../useStableEvent'
import type { ProviderSelection, Session, AgentProvider, RunningSessionRef } from '../../../../lib/types'
import { runChooseProvider } from '../actions/sessionData'
import { sessionKey } from '../sessionList'
import { isPluginEnabled } from '../../../../lib/plugins/enablement'
import { readPinnedTabs } from '../../tabPinsStore'
import { FLOATING_PANE_INDEX } from '../layoutConstants'
import { useCallback, useRef, useEffect } from 'react'
import { runTuiSessionAction, dismissTuiBrumbyAttention, mergeTuiWorktreeTask, findTuiWorktreeTask, removeTuiWorktreeTask } from '../../../../lib/tui/service'
import { type TuiPermissionMode, CLAUDE_PERMISSION_MODE_ORDER } from '../types'
import { isClaudeComposerPermissionMode } from '../../../../lib/claudePermissionMode'
import { cancelComposerSend as cancelComposerSendAction } from '../actions/composer'
import type { PendingPermission, PermissionResponse } from '../../../../lib/permissions'
import { runRespondToTuiPermission, runSubmitTuiQuestion, runRespondToAttentionItem, runSubmitWorktreeTask } from '../actions/interaction'
import type { QuestionResponseOptions } from '../../../../lib/claudeQuestionOutcomes'
import { formatSessionTitle } from '../../../format'
import { NATIVE_OSC_ENABLED, ATTENTION_DONE_LIMIT } from '../timing'
import { toBmpSafe } from '../../bmp'
import { type AttentionItem, attentionItemNeedsInput } from '../../AttentionInboxPopover'
import { keepFiltered } from '../collections'
import { runWorktreeTaskSelectionEffect } from '../effects/app'
import { transcriptText } from '../../transcriptTextWorkerClient'
import { openTranscriptInPager } from '../../transcriptPager'
import { runOpenTeammatesPanel } from '../actions/coordination'
import { isProviderEnabled } from '../../../../lib/plugins/providerPlugins'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { Later } from './later'

export type SessionActions = ReturnType<typeof useSessionActions>

export function useSessionActions({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
  composer,
  geometry,
  reader,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  transcript: TranscriptModel
  rail: RailModel
  composer: ComposerModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  later: Later
}) {
  const { setComposerPaneTargetKey } = props
  const {
    setWorkspaceLaunched,
    setWorkspaceHasSession,
    renderer,
    provider,
    setProvider,
    providerInstanceId,
    setProviderInstanceId,
    providerInstanceIdRef,
    setOverviewPendingTarget,
    setActivePopoverTab,
    setComposerPreferredTargetKey,
  } = shell
  const { setBrumbyAttentionNotes, setSelectedSessionKey, sessionDetail, setSessionDetail } = selection
  const {
    setError,
    setFocusedPane,
    disabledPlugins,
    setAttentionOpen,
    setBackgroundPrompts,
    setAttentionDone,
    attentionRespondingIdCell,
    setAttentionRespondingId,
    setWorktreeModalOpen,
    worktreeDraftCell,
    setWorktreeDraft,
    worktreeBusyCell,
    setWorktreeBusy,
    selectedWorktreeTaskCell,
    setSelectedWorktreeTask,
    selectedWorktreeTaskCacheRef,
    worktreeSubmitInFlightRef,
    setAwaitingPersistedTurn,
    setSearchMode,
    setSearchQuery,
    setSearchMatchIndex,
    setTranscriptCursorKey,
    setExpandedCardKeys,
    setCollapsedCardKeys,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    setResumeMarkerKey,
    restoredReaderStateRef,
    setComposerActive,
    composerDraft,
    setComposerDraft,
    setComposerMentionAttachments,
    setComposerPromptParts,
    composerMentionAttachmentsRef,
    composerPromptPartsRef,
    setComposerSendState,
    setInterruptPressActive,
    backgroundingTasksCell,
    setBackgroundingTasks,
    interruptPressTimeoutRef,
    setPendingPermissions,
    setAsyncQuestionPrompt,
    permissionActionLoadingCell,
    setPermissionActionLoading,
    setPermissionOptionIndex,
    setReattachedRunning,
    reattachedRunningRef,
    reattachedRunningKeyRef,
    reattachMarksRef,
    setQuestionFocusIndex,
    setQuestionOptionIndex,
    questionSelectionsCell,
    setQuestionSelections,
    questionFreeformAnswersCell,
    setQuestionFreeformAnswers,
    setQuestionFreeformEditing,
    setComposerLiveText,
    setComposerLiveReasoning,
    setComposerThinkingTokens,
    setLiveTranscriptMessages,
    queuedComposerSendsRef,
    commitQueuedComposerSends,
    activeComposerTurnRequestIdRef,
    steeredComposerSendsRef,
    setLiveStatus,
    setLiveSubagentText,
    setLiveToolActivities,
    setTuiPermissionModeByKey,
    tuiPermissionModeByKeyRef,
    setOpenTabSessions,
    providerSwitchRef,
    composerAbortRef,
    composerRetryCountRef,
    composerRetryTimerRef,
    composerInterruptPendingRef,
    composerTextareaRef,
    liveToolIndexesRef,
    liveTranscriptBaselineRef,
    liveTextFlushTimerRef,
    pendingLiveTextRef,
    pendingLiveReasoningRef,
    liveTextTargetSessionRef,
  } = interaction
  const { sessionsByKeyRef, clearClosedSession, selectedSession, selectedSessionIdentity } = lifecycle
  const { composerTargetSession, attentionItemsCell, visibleFleetEntriesCell, markAttentionSeen } = attention
  const { liveTranscriptMessagesForSession } = transcript
  const { restoreComposerPromptPartExtmarks, orderedWindowKeys } = composer
  const { openTabByKey, windowItems, laidOutWindowKeys, floatingKey, windowStackFor, windowItemKey, openTabInWindow } = geometry
  const { refreshSessions, clearSessionRunning, closeProviderMenu } = reader

  const chooseProvider = useStableEvent(async (nextProvider: ProviderSelection, targetSession: Session | null = null, nextInstanceId: string | null = null) =>
    runChooseProvider(
      {
        provider,
        providerInstanceIdRef,
        closeProviderMenu,
        setComposerPaneTargetKey,
        setSelectedSessionKey,
        providerSwitchRef,
        setProviderInstanceId,
        setProvider,
        setSessionDetail,
        setTranscriptCursorKey,
        setExpandedCardKeys,
        setCollapsedCardKeys,
        setFollowTail,
        setPendingNewCount,
        setUnreadBoundaryKey,
        setResumeMarkerKey,
        setSearchMode,
        setSearchQuery,
        setSearchMatchIndex,
        restoredReaderStateRef,
        setError,
        refreshSessions,
      },
      nextProvider,
      targetSession,
      nextInstanceId,
    ),
  )

  // Select a session that is already an open tab. If the tab belongs to a
  // different provider than the one currently active, transparently switch
  // providers first (carrying the target session through) so cross-provider
  // tab navigation works without losing the tab's context.
  // Close a tab in the strip, and its window if it has one.
  const closeSessionTab = useStableEvent((session: Session) => {
    const key = sessionKey(session)
    // A pinned tab is closed on purpose: unpin it first.
    if (isPluginEnabled('tab-manager') && readPinnedTabs().has(key)) {
      later.showNotice('info', 'Pinned tab — unpin it to close')
      return
    }
    const pane = windowItems.findIndex((item) => windowItemKey(item) === key)
    if (windowStackFor(key)) later.closeWindowTab(key)
    else if (floatingKey === key) later.closeFloatingWindow()
    else if (pane >= 0) later.closeSplitPane(pane)
    else if (laidOutWindowKeys.has(key)) {
      later.rememberClosedWindow(key)
      later.checkpointWindowLayout()
      later.commitWindowKeys(orderedWindowKeys.filter((entry) => entry !== key))
    }
    setOpenTabSessions((current) => current.filter((tab) => sessionKey(tab) !== key))
    clearClosedSession(key)
  })

  /** True when the session was selected and still needs a window, which the selection effect gives it. */
  const selectTabSession = useStableEvent((session: Session): boolean => {
    setActivePopoverTab(null)
    const key = sessionKey(session)
    setComposerPaneTargetKey(key)
    const existing = windowItems.findIndex((item) => windowItemKey(item) === key)
    if (existing >= 0) {
      setSelectedSessionKey(key)
      later.focusSplitPane(existing)
      return false
    }
    if (floatingKey === key) {
      setSelectedSessionKey(key)
      later.focusSplitPane(FLOATING_PANE_INDEX)
      return false
    }
    if (windowStackFor(key)) {
      later.activateWindowTab(key)
      setOverviewPendingTarget(key)
      return false
    }
    setWorkspaceHasSession(true)
    setWorkspaceLaunched(true)
    const targetProvider: ProviderSelection = session.provider ?? 'claude'
    // A tab from another instance than the one the list is narrowed to is not
    // in that list either; widen to the whole provider.
    const outsideInstance = providerInstanceId !== null && (session.providerInstanceId ?? targetProvider) !== providerInstanceId
    if (provider !== 'all' && (targetProvider !== provider || outsideInstance)) {
      void chooseProvider(targetProvider, session)
      return false
    }
    setSelectedSessionKey(key)
    return true
  })
  // Switching tabs is a selection and nothing else, so the window takes the session in the same
  // render. Callers of selectTabSession that also change the layout leave it to the effect:
  // placing here works from the layout as it was before their change.
  const switchToTab = useStableEvent((session: Session) => {
    if (selectTabSession(session) && openTabByKey.has(sessionKey(session))) openTabInWindow(session)
  })

  // Diagnostics is the diagnostics plugin's; every opener names the session to read.
  const openDiagnostics = useStableEvent((session?: Session | null) => {
    later.runPluginCommandId('diagnostics', session ?? selectedSession)
  })

  // Fire-and-forget push of model/permission changes through the actions
  // route, mirroring MessageView.tsx. For warm Claude sessions the server's
  // claudePool applies these live via setModel/setPermissionMode on the
  // persistent Query; otherwise the change still rides on the next send's
  // body. Skips when no Claude target, or when the target is still pending.
  const pushClaudeControl = useCallback((target: Session | null | undefined, body: Record<string, unknown>): void => {
    if (!target || target.provider !== 'claude' || target.isPending) return
    void runTuiSessionAction(target, body).catch(() => {
      /* swallow */
    })
  }, [])
  later.pushClaudeControl = pushClaudeControl

  const claudePermissionRequests = useRef(new Map<string, symbol>())
  const setClaudeComposerPermissionMode = useStableEvent((target: Session | null | undefined, nextMode: TuiPermissionMode) => {
    if (!target || target.provider !== 'claude') return
    const targetKey = sessionKey(target)
    const current = tuiPermissionModeByKeyRef.current
    const next = current[targetKey] === nextMode ? current : { ...current, [targetKey]: nextMode }
    tuiPermissionModeByKeyRef.current = next
    setTuiPermissionModeByKey(next)
    if (target.isPending) return
    const token = Symbol()
    claudePermissionRequests.current.set(targetKey, token)
    void runTuiSessionAction(target, { action: 'setPermissionMode', permissionMode: nextMode })
      .then((result) => {
        const mode = result.permissionMode
        if (claudePermissionRequests.current.get(targetKey) !== token || !isClaudeComposerPermissionMode(mode)) return
        const latest = tuiPermissionModeByKeyRef.current
        if (latest[targetKey] !== nextMode || mode === nextMode) return
        const applied = { ...latest, [targetKey]: mode }
        tuiPermissionModeByKeyRef.current = applied
        setTuiPermissionModeByKey(applied)
        later.showToggleOutcome('Claude applied permission mode:', mode)
      })
      .catch(() => {
        /* next send carries permissionMode */
      })
      .finally(() => {
        if (claudePermissionRequests.current.get(targetKey) === token) claudePermissionRequests.current.delete(targetKey)
      })
  })
  later.setClaudeComposerPermissionMode = setClaudeComposerPermissionMode

  const cycleClaudeComposerPermissionMode = useStableEvent((target: Session | null | undefined) => {
    if (!target || target.provider !== 'claude') return
    const current = tuiPermissionModeByKeyRef.current[sessionKey(target)] ?? 'default'
    const currentIndex = CLAUDE_PERMISSION_MODE_ORDER.findIndex((mode) => mode === current)
    const next = CLAUDE_PERMISSION_MODE_ORDER[(currentIndex + 1) % CLAUDE_PERMISSION_MODE_ORDER.length]!
    later.showToggleOutcome('Claude permission mode:', next)
    setClaudeComposerPermissionMode(target, next)
  })

  const cancelComposerSend = useStableEvent(() =>
    cancelComposerSendAction({
      composerTargetSession,
      activeComposerTurnRequestIdRef,
      steeredComposerSendsRef,
      setLiveTranscriptMessages,
      composerTextareaRef,
      composerDraft,
      setComposerDraft,
      composerRetryTimerRef,
      composerRetryCountRef,
      liveTranscriptBaselineRef,
      composerInterruptPendingRef,
      composerAbortRef,
      reattachedRunningKeyRef,
      reattachedRunningRef,
      setReattachedRunning,
      reattachMarksRef,
      clearSessionRunning,
      setInterruptPressActive,
      interruptPressTimeoutRef,
      setPendingPermissions,
      setPermissionOptionIndex,
      queuedComposerSendsRef,
      commitQueuedComposerSends,
      composerMentionAttachmentsRef,
      composerPromptPartsRef,
      setComposerMentionAttachments,
      setComposerPromptParts,
      restoreComposerPromptPartExtmarks,
      setComposerSendState,
      setAwaitingPersistedTurn,
      setLiveStatus,
      setComposerLiveText,
      setComposerLiveReasoning,
      setComposerThinkingTokens,
      pendingLiveReasoningRef,
      liveToolIndexesRef,
      liveTextFlushTimerRef,
      pendingLiveTextRef,
      liveTextTargetSessionRef,
      setLiveSubagentText,
      setLiveToolActivities,
    }),
  )

  const backgroundComposerTasks = useStableEvent(async () => {
    const backgroundingTasks = backgroundingTasksCell.get()
    const target = composerTargetSession
    if (!target || target.provider !== 'claude' || target.isPending || backgroundingTasks) return
    setBackgroundingTasks(true)
    try {
      const result = await runTuiSessionAction(target, { action: 'backgroundTasks', provider: 'claude' })
      const backgrounded = result.backgrounded === true
      later.showNotice('info', backgrounded ? 'Claude task moved to background' : 'No foreground Claude task to background', 3500)
    } catch (err) {
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to background Claude task')
    } finally {
      setBackgroundingTasks(false)
    }
  })

  // Cancel a running Claude SDK background task via query.stopTask(). Routed at
  // the live warm pool entry (a fresh control query wouldn't know the task), so
  // it only works while the session is warm — the backend reports stopped:false
  // otherwise.
  const readTaskOutput = useStableEvent(async (target: Session, taskId: string) => {
    if (target.provider !== 'claude' || target.isPending) {
      return { available: false, output: '', totalBytes: 0, truncated: false }
    }
    const result = await runTuiSessionAction(target, { action: 'getTaskOutput', taskId, provider: 'claude' })
    return {
      available: result.available === true,
      output: typeof result.output === 'string' ? result.output : '',
      totalBytes: typeof result.totalBytes === 'number' ? result.totalBytes : 0,
      truncated: result.truncated === true,
    }
  })

  const respondToTuiPermission = useStableEvent(async (permission: PendingPermission, response: PermissionResponse, permissionMode?: TuiPermissionMode) =>
    runRespondToTuiPermission(
      {
        setAsyncQuestionPrompt,
        composerTargetSession,
        permissionActionLoading: permissionActionLoadingCell.get(),
        setPermissionActionLoading,
        setLiveTranscriptMessages,
        setPendingPermissions,
        setPermissionOptionIndex,
        showNotice: later.showNotice,
      },
      permission,
      response,
      permissionMode,
    ),
  )

  // Respond to an ExitPlanMode plan-approval. Approving allows the tool (the SDK
  // exits plan mode for this turn) and switches the composer + warm query to the
  // chosen mode so subsequent turns aren't back in plan mode. Reject keeps planning.
  const respondToTuiPlan = useStableEvent(async (permission: PendingPermission, decision: 'acceptEdits' | 'default' | 'reject') => {
    if (decision === 'reject') {
      await respondToTuiPermission(permission, 'reject')
      return
    }
    const target = composerTargetSession
    if (target) setClaudeComposerPermissionMode(target, decision)
    // The mode rides the approval itself (see claudePermissionDecision), or
    // the CLI's exit from plan mode restores the old mode over it.
    await respondToTuiPermission(permission, 'once', decision)
  })

  // Toggle an AskUserQuestion option for the focused question. Single-select
  // replaces; multi-select adds/removes.
  const toggleTuiQuestionOption = useStableEvent((qi: number, multiSelect: boolean, label: string) => {
    if (!multiSelect) {
      setQuestionFreeformAnswers((prev) => (prev[qi] ? { ...prev, [qi]: '' } : prev))
    }
    setQuestionSelections((prev) => {
      const current = prev[qi] ?? []
      const next = multiSelect ? (current.includes(label) ? current.filter((l) => l !== label) : [...current, label]) : [label]
      return { ...prev, [qi]: next }
    })
  })

  // Submit the AskUserQuestion answers back into the running turn (allows the
  // tool with the user's selections merged into its input).
  const submitTuiQuestion = useStableEvent(async (permission: PendingPermission, options?: QuestionResponseOptions) =>
    runSubmitTuiQuestion(
      {
        composerTargetSession,
        permissionActionLoading: permissionActionLoadingCell.get(),
        questionSelections: questionSelectionsCell.get(),
        questionFreeformAnswers: questionFreeformAnswersCell.get(),
        setQuestionFocusIndex,
        setQuestionOptionIndex,
        setAsyncQuestionPrompt,
        showNotice: later.showNotice,
        composerTextareaRef,
        composerDraft,
        setComposerDraft,
        setComposerActive,
        setFocusedPane,
        setPermissionActionLoading,
        setLiveTranscriptMessages,
        setPendingPermissions,
        setQuestionSelections,
        setQuestionFreeformAnswers,
        setQuestionFreeformEditing,
      },
      permission,
      options,
    ),
  )

  // Desktop-notify that a background turn is blocked on a prompt the user
  // can't see (mirrors the slow-send OSC notification; BMP-sanitized).
  const notifyAttention = useStableEvent((title: string, sessionId: string, sessionProvider: AgentProvider) => {
    const key = sessionKey({ sessionId, provider: sessionProvider })
    const session = sessionsByKeyRef.current.get(key)
    const sessionTitle = session ? formatSessionTitle(session) : sessionId.slice(-8)
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.notifications !== false) {
      try {
        renderer.triggerNotification(toBmpSafe(title), toBmpSafe(`brumby · needs input · ${sessionTitle}`))
      } catch {
        // terminal doesn't support OSC notifications — silently ignore
      }
    }
  })

  // A turn finished on a session the user wasn't viewing — record it in the
  // attention inbox (one entry per session, newest first) and notify.
  const recordAttentionTurnDone = useStableEvent((ref: RunningSessionRef) => {
    const key = sessionKey({ sessionId: ref.sessionId, provider: ref.provider })
    const session = sessionsByKeyRef.current.get(key)
    const title = session ? formatSessionTitle(session) : ref.sessionId.slice(-8)
    setAttentionDone((prev) =>
      [
        { key: `done:${key}:${Date.now()}`, sessionId: ref.sessionId, provider: ref.provider, sessionKey: key, title, createdAt: Date.now() },
        ...prev.filter((item) => item.sessionKey !== key),
      ].slice(0, ATTENTION_DONE_LIMIT),
    )
    if (NATIVE_OSC_ENABLED && renderer.capabilities?.notifications !== false) {
      try {
        renderer.triggerNotification(toBmpSafe('Turn finished'), toBmpSafe(`brumby · ${title}`))
      } catch {
        // terminal doesn't support OSC notifications — silently ignore
      }
    }
  })

  // Answer a plain tool permission straight from the inbox. Questions and plan
  // approvals need their full pickers — those route through openAttentionSession.
  const respondToAttentionItem = useStableEvent(async (item: AttentionItem, response: PermissionResponse) =>
    runRespondToAttentionItem(
      {
        attentionRespondingId: attentionRespondingIdCell.get(),
        setAttentionRespondingId,
        setPendingPermissions,
        setBackgroundPrompts,
        showNotice: later.showNotice,
      },
      item,
      response,
    ),
  )

  const openAttentionSession = useStableEvent((item: AttentionItem) => {
    setAttentionOpen(false)
    if (item.kind === 'turn-done') {
      setAttentionDone((prev) => keepFiltered(prev, (done) => done.key !== item.key))
      markAttentionSeen(item.sessionKey)
    }
    if (item.kind === 'brumby-note' && item.attentionId) {
      setBrumbyAttentionNotes((prev) => keepFiltered(prev, (note) => note.id !== item.attentionId))
      void dismissTuiBrumbyAttention(item.attentionId)
    }
    if (!item.sessionId) return
    if (item.sessionKey === selectedSessionIdentity) {
      setFocusedPane('messages')
      return
    }
    const session = sessionsByKeyRef.current.get(item.sessionKey) ?? ({ sessionId: item.sessionId, provider: item.provider } as Session)
    if (rail.revealInOtherWorkspace(session)) return
    selectTabSession(session)
    setFocusedPane('messages')
  })

  const dismissAttentionItem = useStableEvent((item: AttentionItem) => {
    if (item.kind === 'turn-done') {
      setAttentionDone((prev) => keepFiltered(prev, (done) => done.key !== item.key))
      markAttentionSeen(item.sessionKey)
    } else if (item.kind === 'brumby-note' && item.attentionId) {
      setBrumbyAttentionNotes((prev) => keepFiltered(prev, (note) => note.id !== item.attentionId))
      void dismissTuiBrumbyAttention(item.attentionId)
    }
  })

  // ⌃N: jump straight to whatever needs a human next — prefer prompts over
  // completions, and another session over the one already on screen.
  const jumpToNextAttention = useStableEvent(() => {
    const attentionItems = attentionItemsCell.get()
    const needing = attentionItems.filter(attentionItemNeedsInput)
    const pool = needing.length > 0 ? needing : attentionItems
    if (pool.length === 0) {
      later.showNotice('info', 'Nothing needs attention', 2500)
      return
    }
    const target = pool.find((item) => item.sessionKey !== selectedSessionIdentity) ?? pool[0]!
    openAttentionSession(target)
  })

  // Digits 1-9 jump straight to a fleet cell on the visible page.
  const jumpToFleetEntry = useStableEvent((index: number) => {
    const visibleFleetEntries = visibleFleetEntriesCell.get()
    const entry = visibleFleetEntries[index]
    if (!entry || entry.key === selectedSessionIdentity) return
    const session = sessionsByKeyRef.current.get(entry.key) ?? ({ sessionId: entry.sessionId, provider: entry.provider } as Session)
    selectTabSession(session)
    setFocusedPane('messages')
  })

  // Resolve whether the selected session lives in an agent worktree — drives
  // the composer badge and the merge/discard affordances.
  const selectedSessionCwdForWorktree = selectedSession?.cwd ?? sessionDetail?.info?.cwd ?? null
  useEffect(
    () =>
      runWorktreeTaskSelectionEffect({
        selectedSessionCwdForWorktree,
        setSelectedWorktreeTask,
        selectedWorktreeTaskCacheRef,
      }),
    [selectedSessionCwdForWorktree],
  )

  // Name → isolated worktree + branch + fresh session cwd'd into it, composer
  // focused for the first prompt. The task then runs without touching the main
  // checkout until the user merges it back.
  const submitWorktreeTask = useStableEvent(async () =>
    runSubmitWorktreeTask({
      worktreeDraft: worktreeDraftCell.get(),
      worktreeSubmitInFlightRef,
      selectedSession,
      sessionDetail,
      setWorktreeBusy,
      provider,
      setOpenTabSessions,
      setSelectedSessionKey,
      setComposerPaneTargetKey,
      setComposerPreferredTargetKey,
      prepareCreatedSessionForComposer: later.prepareCreatedSessionForComposer,
      setWorktreeModalOpen,
      setWorktreeDraft,
      setComposerActive,
      showNotice: later.showNotice,
    }),
  )

  // Adopt the task's work: commit whatever the agent left uncommitted, then
  // squash-merge into the main checkout, leaving the result STAGED for review.
  const mergeSelectedWorktreeTask = useStableEvent(async () => {
    const selectedWorktreeTask = selectedWorktreeTaskCell.get(),
      worktreeBusy = worktreeBusyCell.get()
    const task = selectedWorktreeTask
    if (!task || worktreeBusy) return
    setWorktreeBusy(true)
    try {
      const result = await mergeTuiWorktreeTask(task)
      later.showNotice(
        'info',
        result.staged ? `Merged ${task.branch} — changes are staged in the main checkout` : `${task.branch} has no changes to merge`,
        5000,
      )
      const refreshedTask = await findTuiWorktreeTask(task.path).catch(() => null)
      selectedWorktreeTaskCacheRef.current.set(task.path, refreshedTask)
      setSelectedWorktreeTask(refreshedTask)
    } catch (err) {
      later.showNotice('error', err instanceof Error ? err.message : 'Merge failed — resolve in the main checkout')
    } finally {
      setWorktreeBusy(false)
    }
  })

  const discardSelectedWorktreeTask = useStableEvent(async () => {
    const selectedWorktreeTask = selectedWorktreeTaskCell.get(),
      worktreeBusy = worktreeBusyCell.get()
    const task = selectedWorktreeTask
    if (!task || worktreeBusy) return
    setWorktreeBusy(true)
    try {
      await removeTuiWorktreeTask(task, { force: true })
      selectedWorktreeTaskCacheRef.current.set(task.path, null)
      setSelectedWorktreeTask(null)
      later.showNotice('info', `Discarded worktree and branch ${task.branch}`, 5000)
    } catch (err) {
      later.showNotice('error', err instanceof Error ? err.message : 'Failed to remove worktree')
    } finally {
      setWorktreeBusy(false)
    }
  })

  // The control center loads and polls its own data; a command opens it on the latest run.
  const openCoordinationBoard = useStableEvent(() => later.runPluginCommandId('coord-board'))

  const openSelectedTranscriptInPager = useStableEvent(() => {
    const persisted = sessionDetail?.threadedMessages ?? []
    if (!selectedSession || persisted.length + liveTranscriptMessagesForSession.length === 0) {
      later.showNotice('info', 'Open a conversation to page its transcript', 3500)
      return
    }
    const seen = new Set(persisted.map((m) => m.uuid))
    const messages = [...persisted, ...liveTranscriptMessagesForSession.filter((m) => !seen.has(m.uuid))]
    void transcriptText(messages)
      .then((text) => openTranscriptInPager(renderer, text))
      .then(
        (result) => {
          if (!result.ok) later.showNotice('error', `Could not open ${result.command}: ${result.error}`, 5000)
        },
        (err) => {
          later.showNotice('error', `Could not hand the terminal to the pager: ${err instanceof Error ? err.message : String(err)}`, 5000)
        },
      )
  })

  const openTeammatesPanel = useStableEvent(() =>
    runOpenTeammatesPanel({
      showNotice: later.showNotice,
      selectedSession,
    }),
  )

  // Turning the selected provider off in the plugin manager moves the list to all providers still on.
  useEffect(() => {
    if (provider !== 'all' && !isProviderEnabled(provider)) void chooseProvider('all')
  }, [provider, disabledPlugins, chooseProvider])

  return {
    chooseProvider,
    closeSessionTab,
    selectTabSession,
    switchToTab,
    openDiagnostics,
    pushClaudeControl,
    setClaudeComposerPermissionMode,
    cycleClaudeComposerPermissionMode,
    cancelComposerSend,
    backgroundComposerTasks,
    readTaskOutput,
    respondToTuiPermission,
    respondToTuiPlan,
    toggleTuiQuestionOption,
    submitTuiQuestion,
    notifyAttention,
    recordAttentionTurnDone,
    respondToAttentionItem,
    openAttentionSession,
    dismissAttentionItem,
    jumpToNextAttention,
    jumpToFleetEntry,
    submitWorktreeTask,
    mergeSelectedWorktreeTask,
    discardSelectedWorktreeTask,
    openCoordinationBoard,
    openSelectedTranscriptInPager,
    openTeammatesPanel,
  } as const
}
