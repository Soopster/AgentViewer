/** @jsxImportSource @opentui/react */
// The composer's strip, menus, history and prompt parts, up to the state of the turn it would send into.
import { type TuiLiveToolActivity } from '../types'
import { scopeComposerHistory } from './shared'
import { useRef, useEffect, useCallback, useMemo } from 'react'
import {
  type ComposerDraftShape,
  composerDraftLineCount,
  composerSnapshotText,
  attachmentCountLabel,
  computeComposerDraftShape,
  sameComposerDraftShape,
  detectMentionAtCursor,
} from '../composerInput'
import { COMPOSER_DOCK_CHROME_HEIGHT } from '../layoutConstants'
import { useComposerHeightGroup } from '../slices/composerHeight'
import { useComposerReadouts } from '../slices/composerReadouts'
import { rawDocument } from '../../rawTranscript'
import { tuiGlyph, tuiIcon } from '../../icons'
import { useCell, useDerivedCell, useDerived, useCellEffect } from '../../cell'
import type { StripItemEntry } from '../../../../lib/plugins/stripItems'
import type { InlineTextSegment } from '../inlineText'
import { shapeStripSegments, joinStripSegments, isStripStat } from '../../composerStrip'
import {
  runComposerGitSummaryEffect,
  runComposerAffordancesClearEffect,
  runComposerPrewarmEffect,
  runComposerMentionSearchEffect,
  runPlanLimitsEffect,
  runExternalSubagentsEffect,
} from '../effects/composer'
import {
  runBuildComposerStatsSegments,
  runFetchComposerAffordances,
  runRestoreComposerPromptPartExtmarks,
  runActiveComposerPromptPartRanges,
  composerAttachmentsForDisplay,
  runPrepareComposerSubmission,
  runInsertMentionAtCursor,
  runMoveComposerHistory,
} from '../actions/composer'
import { formatLiveOutputTokens } from '../contextMeter'
import { liveHookStatus } from '../derived/composerStatus'
import { useComposerWaitingStatusSeedGroup } from '../slices/composerWaitingStatusSeed'
import { keepEmpty } from '../collections'
import type { Session, SendAttachment } from '../../../../lib/types'
import type { SlashCommandSuggestion } from '../../../../lib/slashCommands'
import type { readViewSessionComposerOptions } from '../../../../lib/sessionBackend'
import { useComposerEngagement } from '../../sessionPrewarm'
import { TUI_SLASH_HINTS } from '../composerConstants'
import { useStableEvent } from '../../useStableEvent'
import type { TextareaRenderable } from '@opentui/core'
import type { ComposerPromptPart, ComposerDraftSnapshot, TuiMentionResult } from '../types'
import { type SelectionAskInput, buildSelectionAskPrompt } from '../../../../lib/selectionAsk'
import { readTuiLineHistory } from '../../../../lib/tui/service'
import type { TuiTranscriptCard } from '../../../format'
import type { TranscriptDiffNote } from '../transcriptDiffSelection'
import { buildDiffCommentComposerPrompt } from '../../../../lib/diffCommentComposer'
import { filePathFromDiffText } from '../transcriptRows'
import { cardClipboardText } from '../clipboard'
import { clamp } from '../util'
import { subagentRosterRows } from '../SubagentRoster'
import { transcriptSubagents } from '../subagentCards'
import { subagentsOfSession, type LiveSubagent } from '../../../../lib/subagentActivity'
import { editTextInEditor } from '../../transcriptPager'
import { type ComposerHistoryScope, writeComposerHistoryScope } from '../../../../lib/tuiComposerState'
import { rewindCandidates } from '../../rewindTargets'
import { useComposerMentionVisibleCountGroup } from '../slices/composerMentionVisibleCount'
import { useComposerKeysTargetTurnGroup } from '../slices/composerKeysTargetTurn'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { Later } from './later'

const NO_ROSTER: LiveSubagent[] = []
const NO_TOOL_ACTIVITIES: TuiLiveToolActivity[] = []

export type ComposerModel = ReturnType<typeof useComposerModel>

export function useComposerModel({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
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
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey } = props
  const {
    writeWorkspaceDraft,
    renderer,
    setPendingTranscriptDiffPrompt,
    viewSpec,
    embeddedComposer,
    windowPresentation,
    fullscreenMode,
    tabsEnabled,
    tabOrientation,
    splitPaneCount,
    splitPinnedKeys,
    splitOrientation,
    windowSurfaces,
    popoverTabs,
    shownPopoverTab,
    workspaceSwitcherVisible,
    headerRows,
    engineeringLayout,
    width,
    height,
    manualComposerHeight,
    windowOrder,
    floatingWindow,
    parkedWindowKeysRef,
    presentationIndexRef,
  } = shell
  const {
    sidebarWidthPreference,
    taskPanelWidth,
    taskPanelExpanded,
    surfacePanelOpen,
    surfacePanelWidth,
    surfacePanelRows,
    surfacePanelExpanded,
    sessions,
    liveSubagentsCell,
    setExternalSubagents,
    TAB_BAR_HEIGHT,
    surfacePanelPlacement,
    sessionDetail,
  } = selection
  const {
    selectedWorktreeTaskCell,
    taskPanelOpen,
    awaitingPersistedTurn,
    searchMode,
    sessionSearchMode,
    contextUsageCell,
    composerActive,
    setComposerActive,
    composerWindowOpen,
    composerHidden,
    composerDraftState,
    composerDraft,
    composerDraftCell,
    setComposerDraft,
    composerDraftStorageKeyRef,
    composerMentionCell,
    setComposerMention,
    composerMentionResultsCell,
    setComposerMentionResults,
    setComposerAgentOptions,
    composerMentionAgentsCell,
    setComposerMentionAgents,
    setComposerMentionIndex,
    composerMentionDismissedStartCell,
    setComposerMentionDismissedStart,
    composerMentionAttachments,
    setComposerMentionAttachments,
    composerPromptParts,
    setComposerPromptParts,
    composerStashCell,
    composerStashOpenCell,
    setComposerStashOpen,
    composerRewindItemsCell,
    setComposerSlashIndex,
    composerSlashDismissedCell,
    setComposerSlashDismissed,
    composerHistoryOpenCell,
    setComposerHistoryOpen,
    composerHistoryIndex,
    setComposerHistoryIndex,
    composerLiveSlashCommandsCell,
    setComposerLiveSlashCommands,
    composerSendState,
    setComposerSendState,
    composerActivitySessionKey,
    interruptPressActiveCell,
    pendingPermissions,
    reattachedRunning,
    questionFocusIndexCell,
    questionOptionIndexCell,
    composerWaitingSeedCell,
    composerErrorCell,
    setComposerError,
    hasLiveText,
    hasLiveReasoning,
    liveTranscriptMessages,
    steeredSendNoticeCell,
    livePromptSuggestionCell,
    liveStatusCell,
    speakingSubagentIds,
    liveOutputTokensCell,
    liveToolActivitiesCell,
    composerEnableWorkflowCell,
    composerFastModeCell,
    tuiEffortCell,
    tuiCopilotModeCell,
    tuiOpenCodeAgentCell,
    setTuiOpenCodeAgent,
    tuiModelOverrideCell,
    tuiReportedModelByKeyCell,
    allSentHistoryCell,
    historyIndexCell,
    setHistoryIndex,
    draftBeforeHistoryCell,
    setDraftBeforeHistory,
    openTabSessions,
    measuredWindowAreaHeight,
    sessionDetailCacheRef,
    sessionContextUsageCacheRef,
    accessoryRows,
    composerTextareaRef,
    composerPastePartTypeIdRef,
    composerDraftRef,
  } = interaction
  const { theme, showRail, sessionsByKeyRef, selectedSession, selectedSessionIdentity } = lifecycle
  const {
    transcriptSession,
    committedSessionKey,
    composerTargetSession,
    composerTargetSessionIdentity,
    activeQueuedComposerSends,
    composerHistoryScopeCell,
    setComposerHistoryScope,
    sentHistoryCell,
    composerProvider,
    composerPermissionModeCell,
    composerCodexApprovalCell,
    composerCodexModeCell,
    composerCopilotPermissionModeCell,
    composerCopilotContextTierCell,
    composerConfig,
    composerAccentColor,
  } = attention
  const { liveAssistantTextCardVisible, transcriptCards } = transcript
  const { gitRepoCwd } = rail

  const composerDraftShapeRef = useRef<ComposerDraftShape | null>(null)
  const composerDraftLines = composerDraftLineCount(
    composerDraft,
    composerTextareaRef.current?.plainText === composerDraft ? composerTextareaRef.current.editorView.getTotalVirtualLineCount() : null,
  )
  const stripExtraRows = viewSpec.stripRows === 'two' ? 1 : 0
  const composerDockChromeHeight = (viewSpec.terminalComposer ? 4 : fullscreenMode ? 1 : COMPOSER_DOCK_CHROME_HEIGHT) + stripExtraRows
  const composerHeightGroup = useComposerHeightGroup({
    composerHeightPreference: manualComposerHeight,
    composerSize: viewSpec.compactComposer && viewSpec.composerSize === 'auto' ? 'compact' : viewSpec.composerSize,
    stripExtraRows,
    embeddedComposer,
    composerDraftLines,
    height,
    reservedHeaderRows: headerRows,
    fullscreenMode,
    composerDockChromeHeight,
    windowPresentation,
    composerTargetSessionIdentity,
    composerWindowOpen,
    composerHidden,
    composerTargetSession,
    sessionDetail,
    selectedSessionKey,
    sessionDetailCacheRef,
    tuiModelOverrideCell,
    tuiReportedModelByKeyCell,
    contextUsageCell,
  })
  const { presentationHidesComposer, composerDockHeight, composerTargetSessionInfo, composerCurrentModelCell, composerModelLookupSettledCell } =
    composerHeightGroup
  // The agents at work under the composer. Their count is all the root needs; the roster reads the rest.
  const rosterShown = viewSpec.agentList === 'list' && !presentationHidesComposer && composerTargetSession !== null
  const turnRunning = reattachedRunning || composerSendState === 'sending'
  const rosterFallback = useMemo(
    () =>
      rosterShown && composerTargetSessionIdentity === selectedSessionKey
        ? transcriptSubagents(transcriptCards, turnRunning, composerTargetSession)
        : NO_ROSTER,
    [rosterShown, composerTargetSessionIdentity, selectedSessionKey, transcriptCards, turnRunning, composerTargetSession],
  )
  const rosterCount =
    useDerived([liveSubagentsCell], () => (rosterShown ? subagentsOfSession(liveSubagentsCell.get(), composerTargetSession).length : 0)) ||
    rosterFallback.length
  const rosterRows = subagentRosterRows(rosterCount, height)
  const followsSubagents = rosterShown || viewSpec.agentWaiting
  useEffect(
    () => runExternalSubagentsEffect({ session: followsSubagents ? composerTargetSession : null, setExternalSubagents }),
    [followsSubagents, composerTargetSession?.provider, composerTargetSession?.providerInstanceId, composerTargetSession?.sessionId],
  )
  const composerAccessoryRows = (composerWindowOpen || composerHidden || presentationHidesComposer ? 0 : accessoryRows) + rosterRows
  const {
    setComposerPlanLimits,
    baseComposerKnobSegmentsCell,
    composerWorkingDirectory,
    composerGitBranch,
    composerGitSummaryCell,
    setComposerGitSummary,
    composerContextUsageCell,
    composerPlanLimitsCell,
    sessionCostUsdCell,
  } = useComposerReadouts({
    composerTargetSession,
    selectedSessionKey,
    contextUsageCell,
    sessionContextUsageCacheRef,
    composerPermissionModeCell,
    theme,
    composerCurrentModelCell,
    composerAccentColor,
    composerModelLookupSettledCell,
    tuiEffortCell,
    tuiOpenCodeAgentCell,
    composerCodexModeCell,
    composerCodexApprovalCell,
    tuiCopilotModeCell,
    composerCopilotPermissionModeCell,
    composerCopilotContextTierCell,
    composerEnableWorkflowCell,
    composerFastModeCell,
    composerTargetSessionInfo,
    selectedDocument: sessionDetail && rawDocument(sessionDetail),
    viewSpec,
  })
  const composerIconSet = viewSpec.composerIconSet ?? viewSpec.iconSet
  const composerPromptIcon = viewSpec.composerPrompt !== 'auto' ? tuiGlyph(composerIconSet, viewSpec.composerPrompt) : tuiIcon(composerIconSet, 'prompt', '')
  // Readings plugins add to the strip. A click runs the item's command, which may open a popover.
  const pluginStripItemsCell = useCell<StripItemEntry[]>([])
  const pluginStripSegmentsCell = useDerivedCell(
    [pluginStripItemsCell],
    () => {
      const pluginStripItems = pluginStripItemsCell.get()
      const tones = { dim: theme.dim, good: theme.green, warn: theme.amber, bad: theme.red }
      return pluginStripItems.map((item): { item: typeof item; segment: InlineTextSegment } => ({
        item,
        segment: {
          text: item.text,
          fg: tones[item.tone],
          part: item.part,
          ...(item.group === 'stats' ? { statRow: true } : {}),
          ...(item.popover ? { action: `popover:${item.part}` as const } : item.command ? { action: `plugin:${item.command}` as const } : {}),
        },
      }))
    },
    [theme.dim, theme.green, theme.amber, theme.red],
  )
  const composerKnobSegmentsCell = useDerivedCell(
    [baseComposerKnobSegmentsCell, pluginStripSegmentsCell],
    () =>
      shapeStripSegments(
        [
          ...baseComposerKnobSegmentsCell.get(),
          ...pluginStripSegmentsCell
            .get()
            .filter((entry) => entry.item.group !== 'location')
            .map((entry) => entry.segment),
        ],
        viewSpec,
        { muted: theme.dim, accent: composerAccentColor, bright: theme.text },
      ).map((segment) => {
        if (segment.part === 'cost' && engineeringLayout.active) return { ...segment, text: segment.text.replace('cost:', 'session cost:') }
        const icon =
          segment.action === 'model' && composerIconSet !== 'standard' ? tuiIcon(composerIconSet, segment.part === 'effort' ? 'effort' : 'model', '') : ''
        return icon ? { ...segment, text: `${icon} ${segment.text}` } : segment
      }),
    [composerIconSet, engineeringLayout.active, composerAccentColor, theme.dim, theme.text, viewSpec],
  )
  useEffect(
    () =>
      runComposerGitSummaryEffect({
        composerWorkingDirectory,
        setComposerGitSummary,
      }),
    [composerWorkingDirectory],
  )
  const composerLocationSegmentsCell = useDerivedCell<InlineTextSegment[]>(
    [pluginStripSegmentsCell, composerGitSummaryCell, selectedWorktreeTaskCell],
    () => {
      const composerGitSummary = composerGitSummaryCell.get(),
        selectedWorktreeTask = selectedWorktreeTaskCell.get(),
        pluginStripSegments = pluginStripSegmentsCell.get()
      const parts: InlineTextSegment[] = []
      if (composerWorkingDirectory) parts.push({ text: `${composerWorkingDirectory}  `, fg: theme.dim, action: 'path', part: 'folder' })
      const branch = composerGitSummary?.branch ?? composerGitBranch
      const gitIcon = tuiIcon(composerIconSet, 'repository', '')
      if (branch) parts.push({ text: gitIcon ? `${gitIcon} ${branch}` : branch, fg: theme.green, action: 'git', part: 'branch' })
      if (composerGitSummary?.modified)
        parts.push({ text: `  ~${composerGitSummary.modified}`, atomic: true, fg: theme.amber, action: 'git', part: 'git-count' })
      if (composerGitSummary?.untracked)
        parts.push({ text: `  ?${composerGitSummary.untracked}`, atomic: true, fg: theme.dim, action: 'git', part: 'git-count' })
      if (composerGitSummary?.stashes) parts.push({ text: `  *${composerGitSummary.stashes}`, atomic: true, fg: theme.amber, action: 'git', part: 'git-count' })
      if (selectedWorktreeTask) {
        const counts = [
          selectedWorktreeTask.dirtyFiles > 0 ? `${selectedWorktreeTask.dirtyFiles} dirty` : null,
          selectedWorktreeTask.aheadCommits > 0 ? `+${selectedWorktreeTask.aheadCommits}` : null,
        ]
          .filter(Boolean)
          .join(' ')
        parts.push({ text: ` · ⧉ worktree task${counts ? ` · ${counts}` : ''}`, fg: theme.amber })
      }
      for (const entry of pluginStripSegments) if (entry.item.group === 'location') parts.push({ ...entry.segment, text: ` · ${entry.segment.text}` })
      return shapeStripSegments(parts, viewSpec, { muted: theme.dim, accent: composerAccentColor, bright: theme.text })
    },
    [composerGitBranch, composerIconSet, composerWorkingDirectory, theme.amber, theme.dim, theme.green, theme.text, composerAccentColor, viewSpec],
  )
  const stripStatRowCell = useDerivedCell(
    [composerKnobSegmentsCell],
    () => (stripExtraRows ? joinStripSegments(composerKnobSegmentsCell.get().filter(isStripStat), viewSpec.stripSeparator, theme.dim) : null),
    [stripExtraRows, theme.dim, viewSpec.stripSeparator],
  )
  const buildComposerStatsSegments = (lineCount: number, draftLength: number) =>
    runBuildComposerStatsSegments(
      {
        stripLayout: viewSpec.stripLayout,
        terminalComposer: viewSpec.terminalComposer,
        detailedStrip: viewSpec.detailedStrip,
        stripHost: viewSpec.stripHost && later.textareaInnerWidth >= 120,
        stripColor: viewSpec.stripColor,
        terminalTitle: viewSpec.terminalSessionTitle
          ? composerTargetSession?.customTitle || composerTargetSession?.summary || composerTargetSession?.firstPrompt || ''
          : undefined,
        composerConfig,
        theme,
        composerAccentColor,
        composerProvider,
        composerAttachmentLabel: later.composerAttachmentLabel,
        composerKnobSegments: stripExtraRows ? composerKnobSegmentsCell.get().filter((segment) => !isStripStat(segment)) : composerKnobSegmentsCell.get(),
        composerLocationSegments: composerLocationSegmentsCell.get(),
        composerWorkingDirectory,
        composerPathIcon: tuiIcon(composerIconSet, 'folder', ''),
        stripBadge: viewSpec.stripBadge,
        stripSeparator: viewSpec.stripSeparator,
        stripOrder: viewSpec.stripOrder,
        stripFolderStyle: viewSpec.stripFolderStyle,
      },
      lineCount,
      draftLength,
    )
  const canBackgroundClaudeCommand = useDerived(
    [liveToolActivitiesCell],
    () =>
      composerTargetSession?.provider === 'claude' &&
      composerSendState === 'sending' &&
      liveToolActivitiesCell.get().some((activity) => activity.status === 'running' && /^(Bash|Agent|Task)$/.test(activity.label)),
  )
  const composerWaitingSuffixCell = useDerivedCell<string | null>(
    [liveOutputTokensCell, interruptPressActiveCell],
    () => {
      const liveOutputTokens = liveOutputTokensCell.get()
      const parts: string[] = []
      // Model, context, and effort already live in the dock footer.
      if (composerSendState === 'sending' && liveOutputTokens > 0) {
        parts.push(`↓ ${formatLiveOutputTokens(liveOutputTokens)} tokens`)
      }
      if (composerSendState === 'sending' && viewSpec.workingAnimation !== 'spinner') {
        const hook = liveHookStatus(liveTranscriptMessages, composerActivitySessionKey)
        if (hook) parts.push(hook)
      }
      // Native CLIs keep the interrupt affordance inside the live status line,
      // not only in the footer — the user's eye is on the spinner, not the hint
      // bar. Mirrors the two-press arm/confirm the ⌃C handler implements.
      if (composerSendState === 'sending') {
        parts.push(interruptPressActiveCell.get() ? '⌃C again to interrupt' : '⌃C cancel')
      }
      if (canBackgroundClaudeCommand) parts.push('⌃B ⌃B background')
      return parts.length > 0 ? parts.join(' · ') : null
    },
    [canBackgroundClaudeCommand, composerSendState, liveTranscriptMessages, composerActivitySessionKey, viewSpec.workingAnimation],
  )

  const { composerWaitingStatusSeedCell, composerSlashOpen, composerSlashCell, composerAffordancesCacheRef, committedSessionKeyRef } =
    useComposerWaitingStatusSeedGroup({
      composerWaitingSeedCell,
      composerTargetSession,
      composerDraftCell,
      composerSlashDismissedCell,
      selectedSession,
      composerLiveSlashCommandsCell,
    })
  useEffect(() => {
    committedSessionKeyRef.current = committedSessionKey
  }, [committedSessionKey])
  const composerAffordancesInFlightRef = useRef(new Set<string>())
  const clearComposerAffordances = useCallback(() => {
    setComposerLiveSlashCommands(keepEmpty)
    setComposerAgentOptions(keepEmpty)
    setComposerMentionAgents(keepEmpty)
    setTuiOpenCodeAgent('')
  }, [])
  const applyComposerAffordances = useCallback(
    (target: Session, commands: SlashCommandSuggestion[], composerOptions: Awaited<ReturnType<typeof readViewSessionComposerOptions>>) => {
      setComposerLiveSlashCommands(commands)
      const agentOptions = composerOptions.agents ?? []
      setComposerAgentOptions(agentOptions)
      setComposerMentionAgents(composerOptions.mentionAgents ?? [])
      if (target.provider === 'opencode') {
        const currentAgent = composerOptions.currentAgent
        setTuiOpenCodeAgent(currentAgent && agentOptions.some((agent) => agent.value === currentAgent) ? currentAgent : (agentOptions[0]?.value ?? ''))
      } else {
        setTuiOpenCodeAgent('')
      }
    },
    [],
  )
  const fetchComposerAffordances = useCallback(
    async (target: Session, key: string) =>
      runFetchComposerAffordances(
        {
          composerAffordancesInFlightRef,
          composerAffordancesCacheRef,
          committedSessionKeyRef,
          applyComposerAffordances,
          clearComposerAffordances,
        },
        target,
        key,
      ),
    [applyComposerAffordances, clearComposerAffordances],
  )
  const { composerEngaged, engageComposer } = useComposerEngagement(composerActive, committedSessionKey)
  useEffect(
    () =>
      runComposerAffordancesClearEffect({
        transcriptSession,
        committedSessionKey,
        clearComposerAffordances,
        composerAffordancesCacheRef,
        applyComposerAffordances,
        fetchComposerAffordances,
      }),
    [committedSessionKey, fetchComposerAffordances],
  )
  // Composer engagement: warm the send path while the user types, then fetch
  // the deferred Claude affordances. Prewarm spawns the pool Query the send
  // will attach to (removing the ~1-3s CLI boot from first-token latency) or
  // resumes the Codex thread; running the affordances fetch AFTER it lets the
  // Claude branch reuse the warm Query instead of spawning a second CLI.
  const composerPrewarmInFlightRef = useRef(new Set<string>())
  useCellEffect(
    [tuiEffortCell, tuiModelOverrideCell],
    () =>
      runComposerPrewarmEffect({
        transcriptSession,
        committedSessionKey,
        sessionsByKeyRef,
        composerEngaged,
        composerAffordancesCacheRef,
        composerPrewarmInFlightRef,
        tuiModelOverride: tuiModelOverrideCell.get(),
        tuiEffort: tuiEffortCell.get(),
        fetchComposerAffordances,
      }),
    [committedSessionKey, composerEngaged, fetchComposerAffordances],
  )
  const composerSlashHint = useMemo(() => {
    if (!composerSlashOpen) return ''
    const provider = selectedSession?.provider ?? 'claude'
    const suggestions = TUI_SLASH_HINTS[provider] ?? TUI_SLASH_HINTS.claude
    return `slash · ${suggestions.join(' · ')}`
  }, [composerSlashOpen, selectedSession?.provider])

  const composerMentionSourceSession = composerTargetSession ?? selectedSession
  const composerMentionSearchSession = useMemo(() => {
    if (!composerMentionSourceSession) return null
    const parentSessionId = composerMentionSourceSession.parentSessionId
    if (!parentSessionId) return composerMentionSourceSession
    const parentSession =
      sessions.find((session) => session.sessionId === parentSessionId && session.provider === composerMentionSourceSession.provider) ??
      openTabSessions.find((session) => session.sessionId === parentSessionId) ??
      sessions.find((session) => session.sessionId === parentSessionId)
    return parentSession ?? composerMentionSourceSession
  }, [composerMentionSourceSession, openTabSessions, sessions])
  const composerMentionProvider = composerMentionSourceSession?.provider ?? 'claude'
  const composerMentionCwd = composerMentionSearchSession?.cwd ?? composerMentionSourceSession?.cwd ?? null

  useCellEffect(
    [composerMentionCell, composerMentionAgentsCell],
    () => {
      const mention = composerMentionCell.get()
      return runComposerMentionSearchEffect({
        composerMention: mention,
        setComposerMentionResults,
        composerMentionProvider,
        composerMentionAgents: composerMentionAgentsCell.get(),
        composerMentionCwd,
        setComposerMentionIndex,
        mentionAddressesTerminals: mention ? /^(\s*@\S+\s+)*\s*$/.test(composerDraftCell.get().slice(0, mention.start)) : false,
      })
    },
    [composerMentionCwd, composerMentionProvider],
  )

  const ensureComposerPastePartTypeId = useStableEvent((renderable: TextareaRenderable): number => {
    let typeId = composerPastePartTypeIdRef.current
    if (typeId == null) {
      typeId = renderable.extmarks.registerType('composer-paste')
      composerPastePartTypeIdRef.current = typeId
    }
    return typeId
  })

  const restoreComposerPromptPartExtmarks = useStableEvent((parts: ComposerPromptPart[], text: string) =>
    runRestoreComposerPromptPartExtmarks(
      {
        composerTextareaRef,
        ensureComposerPastePartTypeId,
      },
      parts,
      text,
    ),
  )

  const makeComposerSnapshot = useStableEvent((): ComposerDraftSnapshot => ({
    text: composerTextareaRef.current?.plainText ?? composerDraft,
    attachments: [...composerMentionAttachments],
    promptParts: [...composerPromptParts],
    cursorOffset: composerTextareaRef.current?.cursorOffset,
  }))

  const applyComposerSnapshot = useStableEvent((snapshot: ComposerDraftSnapshot) => {
    const text = snapshot.text
    composerTextareaRef.current?.setText(text)
    if (composerTextareaRef.current) composerTextareaRef.current.cursorOffset = snapshot.cursorOffset ?? text.length
    setComposerDraft(text)
    setComposerMentionAttachments(snapshot.attachments)
    setComposerPromptParts(snapshot.promptParts)
    restoreComposerPromptPartExtmarks(snapshot.promptParts, text)
  })

  // `trailing` follows the prompt, and the cursor lands after it: a prompt that
  // ends on the line the user is meant to finish passes ''.
  const appendDiffCommentPromptToComposer = useStableEvent((prompt: string, trailing = '\n\n') => {
    const trimmed = trailing ? prompt.trim() : prompt.trimStart()
    if (!trimmed.trim()) return
    const existing = composerTextareaRef.current?.plainText ?? composerDraft
    const separator = existing.length > 0 ? (existing.endsWith('\n') ? '\n' : '\n\n') : ''
    const next = `${existing}${separator}${trimmed}${trailing}`
    applyComposerSnapshot({
      text: next,
      attachments: [...composerMentionAttachments],
      promptParts: [...composerPromptParts],
      cursorOffset: next.length,
    })
    setComposerActive(true)
  })

  // A "why" with no history of its own asks the provenance index and git
  // blame who wrote the lines; every other intent goes straight in.
  const askAgentAboutSelection = useStableEvent(async (input: SelectionAskInput) => {
    let request = input
    if (input.intent === 'why' && !input.history && gitRepoCwd) {
      later.showNotice('info', 'Looking up who wrote these lines…')
      const history = await readTuiLineHistory(gitRepoCwd, input.filePath, input.startLine, input.endLine).catch(() => [])
      request = { ...input, history }
    }
    appendDiffCommentPromptToComposer(buildSelectionAskPrompt(request), request.intent === 'ask' ? '' : '\n\n')
    later.showNotice(
      'info',
      `${request.filePath.split('/').pop()} ${request.startLine === request.endLine ? `L${request.startLine}` : `L${request.startLine}-${request.endLine}`} added to composer`,
    )
  })

  const sendTranscriptDiffNoteToComposer = useStableEvent((card: TuiTranscriptCard, note: TranscriptDiffNote, label: string, diffText: string | null) => {
    if (committedSessionKey) sendScopedTranscriptDiffNote(committedSessionKey, card, note, label, diffText)
  })

  const sendScopedTranscriptDiffNote = useStableEvent(
    (namespace: string, card: TuiTranscriptCard, note: TranscriptDiffNote, label: string, diffText: string | null) => {
      setPendingTranscriptDiffPrompt({
        target: namespace,
        prompt: buildDiffCommentComposerPrompt({
          filePath: filePathFromDiffText(diffText, card.label),
          range: note.range,
          comment: note.text,
          context: diffText ?? cardClipboardText(card),
          source: `Transcript diff card ${label}`,
        }),
      })
      setComposerPaneTargetKey(namespace)
    },
  )

  const activeComposerPromptPartRanges = useStableEvent((text: string, parts: ComposerPromptPart[]) =>
    runActiveComposerPromptPartRanges(
      {
        composerTextareaRef,
        composerPastePartTypeIdRef,
      },
      text,
      parts,
    ),
  )

  const displayAttachments = useStableEvent((text: string, attachments: SendAttachment[], parts: ComposerPromptPart[]) =>
    composerAttachmentsForDisplay({ activeComposerPromptPartRanges }, text, attachments, parts),
  )

  const prepareComposerSubmission = useStableEvent((visibleText: string, attachments: SendAttachment[], parts: ComposerPromptPart[]) =>
    runPrepareComposerSubmission(
      {
        activeComposerPromptPartRanges,
      },
      visibleText,
      attachments,
      parts,
    ),
  )

  const insertMentionAtCursor = useStableEvent((entry: TuiMentionResult) =>
    runInsertMentionAtCursor(
      {
        composerTextareaRef,
        composerMention: composerMentionCell.get(),
        composerMentionCwd,
        setComposerDraft,
        setComposerMentionAttachments,
        setComposerMention,
        setComposerMentionResults,
      },
      entry,
    ),
  )

  const insertSlashAtCursor = useCallback((command: string) => {
    const renderable = composerTextareaRef.current
    if (!renderable) return
    const text = renderable.plainText
    const newlineIdx = text.indexOf('\n')
    const after = newlineIdx === -1 ? '' : text.slice(newlineIdx)
    const insertion = `${command} `
    const next = `${insertion}${after}`
    renderable.setText(next)
    renderable.cursorOffset = insertion.length
    setComposerDraft(next)
    setComposerSlashIndex(0)
  }, [])

  const selectComposerHistoryEntry = useStableEvent((displayIndex: number) => {
    const sentHistory = sentHistoryCell.get()
    if (sentHistory.length === 0) return
    const nextDisplayIndex = clamp(displayIndex, 0, sentHistory.length - 1)
    const sourceIndex = sentHistory.length - 1 - nextDisplayIndex
    const replacement = sentHistory[sourceIndex] ?? { text: '', attachments: [], promptParts: [] }
    setComposerHistoryIndex(nextDisplayIndex)
    setHistoryIndex(sourceIndex)
    applyComposerSnapshot(replacement)
  })

  const openComposerHistory = useStableEvent((displayIndex = 0) => {
    const sentHistory = sentHistoryCell.get()
    const composerHistoryOpen = composerHistoryOpenCell.get()
    const historyIndex = historyIndexCell.get()
    if (sentHistory.length === 0) return
    if (!composerHistoryOpen && historyIndex === -1) {
      setDraftBeforeHistory(makeComposerSnapshot())
    }
    setComposerMention(null)
    setComposerMentionResults(keepEmpty)
    setComposerStashOpen(false)
    setComposerHistoryOpen(true)
    selectComposerHistoryEntry(displayIndex)
  })

  // ⌃R, as in the native CLIs: the newest earlier prompt containing what was
  // typed; pressed again, the next older match.
  const searchComposerHistory = useStableEvent(() => {
    const sentHistory = sentHistoryCell.get()
    const composerHistoryOpen = composerHistoryOpenCell.get()
    const draftBeforeHistory = draftBeforeHistoryCell.get()
    const query = (composerHistoryOpen ? composerSnapshotText(draftBeforeHistory) : composerDraft).trim().toLowerCase()
    for (let display = composerHistoryOpen ? composerHistoryIndex.get() + 1 : 0; display < sentHistory.length; display += 1) {
      const entry = sentHistory[sentHistory.length - 1 - display]
      if (entry && (!query || composerSnapshotText(entry).toLowerCase().includes(query))) {
        openComposerHistory(display)
        return
      }
    }
    later.showNotice('info', query ? `No earlier prompt contains "${query}"` : 'No earlier prompts yet')
  })

  // ⌃G, as in Claude Code and Codex: write the prompt in $VISUAL/$EDITOR.
  const editComposerInExternalEditor = useStableEvent(() => {
    const current = composerTextareaRef.current?.plainText ?? composerDraft
    void editTextInEditor(renderer, current).then(
      (result) => {
        if (!result.ok) {
          later.showNotice('error', `${result.command}: ${result.error}`)
          return
        }
        composerTextareaRef.current?.setText(result.text)
        setComposerDraft(result.text)
      },
      (err) => {
        later.showNotice('error', `Could not hand the terminal to the editor: ${err instanceof Error ? err.message : String(err)}`)
      },
    )
  })

  const toggleComposerHistoryScope = useStableEvent(() => {
    const composerHistoryScope = composerHistoryScopeCell.get(),
      allSentHistory = allSentHistoryCell.get()
    const nextScope: ComposerHistoryScope = composerHistoryScope === 'session' ? 'all' : 'session'
    setComposerHistoryScope(nextScope)
    writeComposerHistoryScope(nextScope)
    const raw = sessionDetail?.rawMessages
    const transcriptPrompts =
      nextScope === 'session' && composerTargetSession && raw && raw[0]?.session_id === composerTargetSession.id
        ? rewindCandidates(raw)
            .reverse()
            .map((candidate) => candidate.text)
        : null
    const nextEntries = scopeComposerHistory(allSentHistory, nextScope, composerTargetSessionIdentity, transcriptPrompts).entries
    const newest = nextEntries[nextEntries.length - 1]
    if (!newest) return
    setComposerHistoryIndex(0)
    setHistoryIndex(nextEntries.length - 1)
    applyComposerSnapshot(newest)
  })

  const commitComposerHistory = useCallback(() => {
    setComposerHistoryOpen(false)
    setComposerHistoryIndex(0)
  }, [])

  const cancelComposerHistory = useStableEvent(() => {
    const draftBeforeHistory = draftBeforeHistoryCell.get()
    setComposerHistoryOpen(false)
    setComposerHistoryIndex(0)
    applyComposerSnapshot(draftBeforeHistory)
    setHistoryIndex(-1)
  })

  const moveComposerHistory = useStableEvent((delta: number) =>
    runMoveComposerHistory(
      {
        sentHistory: sentHistoryCell.get(),
        composerHistoryOpen: composerHistoryOpenCell.get(),
        historyIndex: historyIndexCell.get(),
        openComposerHistory,
        cancelComposerHistory,
        composerHistoryIndex,
        selectComposerHistoryEntry,
      },
      delta,
    ),
  )

  const handleComposerContentChange = useStableEvent(() => {
    const sentHistory = sentHistoryCell.get()
    const composerError = composerErrorCell.get()
    const composerMention = composerMentionCell.get(),
      composerSlashDismissed = composerSlashDismissedCell.get()
    const historyIndex = historyIndexCell.get(),
      composerMentionDismissedStart = composerMentionDismissedStartCell.get()
    const renderable = composerTextareaRef.current
    const text = renderable?.plainText ?? ''
    const cursor = renderable?.cursorOffset ?? text.length
    // Typing writes the draft quietly. The root re-renders only when something it draws from the
    // draft changed (see ComposerDraftShape).
    const virtualLines = renderable ? renderable.editorView.getTotalVirtualLineCount() : null
    const attachments =
      composerPromptParts.length > 0 || composerMentionAttachments.length > 0
        ? (attachmentCountLabel(displayAttachments(text, composerMentionAttachments, composerPromptParts)) ?? '')
        : ''
    const nextShape = { ...computeComposerDraftShape(text, later.textareaInnerWidth, later.composerWindowInputWidth, virtualLines), attachments }
    composerDraftRef.current = text
    composerDraftState.write(text, !sameComposerDraftShape(composerDraftShapeRef.current, nextShape))
    if (composerDraftStorageKeyRef.current) writeWorkspaceDraft(composerDraftStorageKeyRef.current, text)
    if (historyIndex !== -1 && text !== (sentHistory[historyIndex]?.text ?? '')) setHistoryIndex(-1)
    if (composerError) setComposerError(null)
    if (composerSendState === 'error') setComposerSendState('idle')
    const mention = detectMentionAtCursor(text, cursor)
    const dismissedStart = composerMentionDismissedStart
    if (!mention || (dismissedStart !== null && mention.start !== dismissedStart)) {
      if (dismissedStart !== null) setComposerMentionDismissedStart(null)
    }
    const nextMention = !mention || (dismissedStart !== null && mention.start === dismissedStart) ? null : mention
    if (nextMention && (!composerMention || composerMention.start !== nextMention.start || composerMention.query !== nextMention.query)) {
      setComposerMentionIndex(0)
    }
    setComposerMention((current) => {
      if (!nextMention) return current ? null : current
      return current && current.start === nextMention.start && current.query === nextMention.query ? current : nextMention
    })
    if (!nextShape.slashLine) {
      setComposerSlashIndex(0)
      if (composerSlashDismissed) setComposerSlashDismissed(false)
    }
  })
  const { composerListRows, composerPopoverHeight, hasSubagentTail, activeRunningToolCountCell, composerActivityVisible, visibleComposerSending } =
    useComposerMentionVisibleCountGroup({
      composerMentionResultsCell,
      composerSlashCell,
      sentHistoryCell,
      composerStashCell,
      composerRewindItemsCell,
      presentationHidesComposer,
      composerWindowOpen,
      composerActive,
      composerMentionCell,
      composerHistoryOpenCell,
      composerStashOpenCell,
      speakingSubagentIds,
      liveToolActivitiesCell,
      composerActivitySessionKey,
      selectedSessionIdentity,
      composerSendState,
    })
  const composerTurnStatusInBorder =
    !viewSpec.terminalComposer &&
    visibleComposerSending &&
    !embeddedComposer &&
    !fullscreenMode &&
    !composerWindowOpen &&
    !composerHidden &&
    !presentationHidesComposer
  const visibleAwaitingPersistedTurn = composerActivityVisible && awaitingPersistedTurn
  const visibleLiveText = composerActivityVisible && hasLiveText
  const visibleComposerErrorCell = useDerivedCell([composerErrorCell], () => (composerActivityVisible ? composerErrorCell.get() : null), [
    composerActivityVisible,
  ])
  const visibleLiveToolActivitiesCell = useDerivedCell(
    [liveToolActivitiesCell],
    () => (composerActivityVisible ? liveToolActivitiesCell.get() : NO_TOOL_ACTIVITIES),
    [composerActivityVisible],
  )
  const visibleRunningToolCountCell = useDerivedCell([activeRunningToolCountCell], () => (composerActivityVisible ? activeRunningToolCountCell.get() : 0), [
    composerActivityVisible,
  ])
  // The live tools row as the view shapes it. Hidden means an empty list, which also drops its rows from the dock's height.
  const toolsRowActivitiesCell = useDerivedCell(
    [visibleLiveToolActivitiesCell],
    () => {
      const visibleLiveToolActivities = visibleLiveToolActivitiesCell.get()
      if (viewSpec.toolsRow === 'off') return []
      if (viewSpec.toolsRow === 'count') return visibleLiveToolActivities
      const keep = viewSpec.toolsLatest === 'all' ? Infinity : Number(viewSpec.toolsLatest)
      const only = viewSpec.toolsRow === 'running' ? visibleLiveToolActivities.filter((a) => a.status === 'running') : visibleLiveToolActivities
      return only.length > keep ? only.slice(-keep) : only
    },
    [viewSpec.toolsRow, viewSpec.toolsLatest],
  )
  // A stalled owned stream can drop composerSendState to idle while the turn
  // continues server-side. Treat reconciliation and reattachment as running
  // everywhere that reserves or renders the live-turn status row. Owned state
  // is visible only on its origin tab; reattachedRunning is already scoped to
  // the selected session by reconcileSelectedRunningRegistry.
  // A turn blocked on the user must say so, not keep cycling "Warming the
  // context…" while a question or an approval waits to be answered.
  const composerPendingAsk = pendingPermissions.find((entry) => entry.sessionId === composerTargetSession?.sessionId) ?? null
  const composerWaitingOnUser = composerPendingAsk
    ? (composerPendingAsk.questions?.length ?? 0) > 0
      ? 'Waiting for your answer'
      : 'Waiting for your approval'
    : null
  const turnRunningForComposer = visibleComposerSending || reattachedRunning || visibleAwaitingPersistedTurn
  // Plan limits are re-read between turns (a turn is what spends them) and as
  // the composer engages, through the session's warm entry — never a spawn.
  useEffect(
    () =>
      runPlanLimitsEffect({
        composerTargetSession,
        setComposerPlanLimits,
        composerActive,
        turnRunningForComposer,
      }),
    [composerActive, composerTargetSession?.provider, composerTargetSession?.providerInstanceId, composerTargetSession?.sessionId, turnRunningForComposer],
  )
  const composerKeysTargetTurnGroup = useComposerKeysTargetTurnGroup({
    accessoryRows: composerAccessoryRows,
    tabBarHeight: TAB_BAR_HEIGHT,
    visibleComposerSending,
    reattachedRunning,
    visibleComposerErrorCell,
    visibleAwaitingPersistedTurn,
    embeddedComposer,
    activeQueuedComposerSends,
    visibleLiveText,
    steeredSendNoticeCell,
    pendingPermissions,
    questionFocusIndexCell,
    questionOptionIndexCell,
    height,
    workspaceSwitcherVisible,
    searchMode,
    sessionSearchMode,
    composerDockHeight,
    composerPopoverHeight,
    presentationHidesComposer,
    composerTurnStatusInBorder,
    composerActivityVisible,
    hasSubagentTail,
    visibleLiveToolActivitiesCell: toolsRowActivitiesCell,
    visibleRunningToolCountCell,
    livePromptSuggestionCell,
    composerSendState,
    hideLiveText: !viewSpec.liveText,
    liveAssistantTextCardVisible,
    liveStatusCell,
    hasLiveReasoning,
    hideLiveReasoning: !viewSpec.liveReasoning,
    composerTargetSession,
    sessionDetail,
    width,
    composerWindowOpen,
    composerHidden,
    fullscreenMode,
    surfacePanelOpen,
    surfacePanelPlacement,
    surfacePanelExpanded,
    surfacePanelRows,
    taskPanelOpen,
    showRail,
    sidebarWidthPreference,
    taskPanelExpanded,
    taskPanelWidth,
    surfacePanelWidth,
    openTabSessions,
    popoverTabs,
    selectedSession,
    tabsEnabled,
    tabOrientation,
    splitPinnedKeys,
    selectedSessionKey,
    splitOrientation,
    measuredWindowAreaHeight,
    splitPaneCount,
    windowOrder,
    windowSurfaces,
    windowPresentation,
    floatingWindow,
    shownPopoverTab,
    parkedWindowKeysRef,
  })
  const { windowZoom, orderedWindowKeys } = composerKeysTargetTurnGroup
  later.orderedWindowKeys = orderedWindowKeys
  presentationIndexRef.current = windowZoom

  return {
    ...composerHeightGroup,
    ...composerKeysTargetTurnGroup,
    composerDraftShapeRef,
    composerDraftLines,
    composerAccessoryRows,
    rosterRows,
    rosterFallback,
    composerWorkingDirectory,
    composerContextUsageCell,
    composerPlanLimitsCell,
    sessionCostUsdCell,
    composerIconSet,
    composerPromptIcon,
    pluginStripItemsCell,
    composerKnobSegmentsCell,
    composerLocationSegmentsCell,
    stripStatRowCell,
    buildComposerStatsSegments,
    composerWaitingSuffixCell,
    composerWaitingStatusSeedCell,
    composerSlashOpen,
    composerSlashCell,
    fetchComposerAffordances,
    engageComposer,
    composerSlashHint,
    ensureComposerPastePartTypeId,
    restoreComposerPromptPartExtmarks,
    makeComposerSnapshot,
    applyComposerSnapshot,
    appendDiffCommentPromptToComposer,
    askAgentAboutSelection,
    sendTranscriptDiffNoteToComposer,
    sendScopedTranscriptDiffNote,
    displayAttachments,
    prepareComposerSubmission,
    insertMentionAtCursor,
    insertSlashAtCursor,
    selectComposerHistoryEntry,
    searchComposerHistory,
    editComposerInExternalEditor,
    toggleComposerHistoryScope,
    commitComposerHistory,
    cancelComposerHistory,
    moveComposerHistory,
    handleComposerContentChange,
    composerListRows,
    composerPopoverHeight,
    composerActivityVisible,
    visibleComposerSending,
    composerTurnStatusInBorder,
    visibleAwaitingPersistedTurn,
    visibleLiveText,
    visibleComposerErrorCell,
    visibleLiveToolActivitiesCell,
    visibleRunningToolCountCell,
    toolsRowActivitiesCell,
    composerWaitingOnUser,
    turnRunningForComposer,
  } as const
}
