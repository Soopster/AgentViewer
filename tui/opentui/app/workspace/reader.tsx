/** @jsxImportSource @opentui/react */
// The rows left for the transcript once the composer, tabs and banners have theirs.
import { useMemo } from 'react'
import { useStableEvent } from '../../useStableEvent'
import { writeTuiDiffLayout } from '../../../../lib/tui/service'
import type { DiffToggle } from '../DiffFooter'
import { useVisibleTabsGroup } from '../slices/visibleTabs'
import { useDerived, useCellEffect } from '../../cell'
import { useTranscriptViewportRowsGroup } from '../slices/transcriptViewportRows'
import { useActiveStripIndexGroup } from '../slices/activeStripIndex'
import { sessionKey } from '../sessionList'
import { useRefreshSelectedSessionDetailGroup } from '../slices/refreshSelectedSessionDetail'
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
import type { Later } from './later'

export type ReaderGeometry = ReturnType<typeof useReaderGeometry>

export function useReaderGeometry({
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
  later: Later
}) {
  const { selectedSessionKey } = props
  const {
    spacesState,
    workspacesEnabled,
    provider,
    providerInstanceId,
    providerInstanceIdRef,
    providerInstances,
    setProviderInstances,
    themeMode,
    setThemeMode,
    setThemeFollowsTerminal,
    themeFollowsTerminalRef,
    themeSlotsRef,
    transcriptDiffNotesCell,
    transcriptDiffDraftCell,
    hoveredTranscriptDiffAnchorCell,
    transcriptDiffPlainCardKeysCell,
    transcriptDiffHiddenLineNumberCardKeysCell,
    transcriptDiffHiddenHunkHeaderCardKeysCell,
    transcriptDiffRowCursorByCardKeyCell,
    transcriptDiffSelectionAnchorByCardKeyCell,
    agentToolCursorByGroupKeyCell,
    setAgentToolCursorByGroupKey,
    transcriptView,
    viewAppTabs,
    isChatLikeView,
    isScrollbackView,
    isStreamView,
    embeddedComposer,
    focusMode,
    stickyHeaders,
    fullscreenMode,
    tabsEnabled,
    splitPaneCount,
    splitPinnedKeys,
    coordinatorBadges,
    windowSurfaceMeta,
    popoverTabs,
    shownPopoverTab,
    height,
  } = shell
  const {
    velocityScrollEnabled,
    pendingInboxEditsRef,
    sessions,
    setSessions,
    sessionsRef,
    setRunningSessions,
    showToolCalls,
    tabDisplay,
    TAB_BAR_HEIGHT,
    otherSpaceProvidersRef,
    setSelectedSessionKey,
    railBrowse,
    setSessionDetail,
    sessionDetailRef,
  } = selection
  const {
    setLoadingSessions,
    setLoadingDetail,
    setError,
    setProviderMenuOpen,
    setProviderMenuIndex,
    setThemeMenuOpen,
    attentionDoneCell,
    ownsComposerStream,
    setAwaitingPersistedTurn,
    searchMatchIndexCell,
    setSearchMatchIndex,
    sessionSearchQueryCell,
    setTranscriptCursorKey,
    expandedCardKeys,
    setExpandedCardKeys,
    collapsedCardKeys,
    setCollapsedCardKeys,
    followTail,
    setFollowTail,
    pendingNewCountCell,
    setPendingNewCount,
    setUnreadBoundaryKey,
    resumeMarkerKeyCell,
    bootstrapped,
    setContextUsage,
    setContextUsageStatus,
    composerWindowOpen,
    composerHidden,
    reattachedRunningKeyRef,
    setComposerLiveText,
    setLiveTranscriptMessages,
    liveTranscriptStore,
    setTuiReportedModelByKey,
    openTabSessions,
    velocityScrollStateRef,
    sessionRequestRef,
    detailRequestRef,
    providerSwitchRef,
    loader,
    sessionDetailCacheRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    sessionMetadataInFlightRef,
    liveToolIndexesRef,
    liveTranscriptBaselineRef,
    awaitingPersistedTurnRef,
    pendingLiveTextRef,
    loadingDetailRef,
    foregroundLoadInFlightRef,
    pendingForegroundLoadRef,
    navDetailSetAtRef,
    backgroundRefreshInFlightRef,
    sessionDetailMtimeRef,
    selectedSessionKeyRef,
    openTabSessionsRef,
    runningSessionsRef,
    tabsEnabledRef,
    themeMenuOriginRef,
    densityRef,
    showToolCallsRef,
  } = interaction
  const { presentationFocusMode, sessionsByKeyRef, selectedSession } = lifecycle
  const {
    activateTranscriptDiffHover,
    openScopedTranscriptDiffNote,
    setTranscriptDiffSelectionAnchorForCard,
    setTranscriptDiffRowCursorForCard,
    composerTargetSessionIdentity,
    composerTargetSessionRef,
    teamAttention,
    recentlyWrittenKeysCell,
    sidebarSessionActivityCell,
    fleetStripVisible,
  } = attention
  const { groupedToolView, visibleTranscriptCards, transcriptIndexByKey, jumpToTranscriptIndex } = transcript
  const {
    resolvedExpandedKeys,
    searchMatchesCell,
    readCursorIndex,
    unreadBoundaryIndex,
    normalizedSessionQueryCell,
    spaceSessionsCell,
    scratchFilterCell,
    settledFilterCell,
    sidebarFilteredSessionsCell,
    sidebarEntriesCell,
    sidebarSortLabel,
    sidebarSubagentCursorCell,
    setSidebarSubagentCursor,
    selectedSidebarEntryIndexCell,
    coordinatorHeaderCounts,
  } = rail
  const {
    presentationHidesComposer,
    composerDockHeight,
    composerCurrentModelCell,
    composerModelLookupSettledCell,
    composerAccessoryRows,
    sendScopedTranscriptDiffNote,
    composerListRows,
    composerPopoverHeight,
    turnRunningForComposer,
    composerStatusBlockHeight,
    effectiveSurfacePanelRows,
    mainContentHeight,
    sidebarWidth,
    verticalTabsWidth,
    readerAreaWidth,
    heldPreview,
  } = composer
  const { openTabByKey, laidOutWindowKeys, readerRowBudget, rightSidePanelVisible, composerAreaOffset, composerWindowHeight, composerLineCounts } = geometry

  const composerVisualLineCount = composerLineCounts.dock
  const composerWindowVisualLineCount = composerLineCounts.window
  const composerWindowSuggestionHeight = composerListRows
  const composerWindowHeaderHeight = 2
  const composerWindowFooterHeight = 2
  const composerWindowEditorHeight = Math.max(
    4,
    composerWindowHeight - composerWindowHeaderHeight - composerWindowFooterHeight - composerWindowSuggestionHeight - 2,
  )
  const { isPreviewMode, visibleTabSessions, showTabs, showHorizontalTabs, pinnedRowCount } = useVisibleTabsGroup({
    selectedSessionKey,
    laidOutWindowKeys,
    openTabSessions,
    selectedSession,
    fullscreenMode,
    tabsEnabled,
    popoverTabs,
    verticalTabsWidth,
    heldPreview,
  })
  const showPreviewBar = false
  // SCROLLBACK has no card for these actions to apply to, and its own keys are
  // already in the status bar.
  const streamActionFooterRows = isChatLikeView && !isScrollbackView && !embeddedComposer && visibleTranscriptCards.length > 0 ? 1 : 0
  const chatTurnStatusRows = embeddedComposer && turnRunningForComposer && visibleTranscriptCards.length > 0 ? 1 : 0
  // Two-row "new messages" banner above the transcript; see where it renders.
  const newMessagesWaiting = useDerived([pendingNewCountCell], () => pendingNewCountCell.get() > 0)
  const tailBannerRows = !followTail && (!isScrollbackView || newMessagesWaiting) ? 2 : 0
  // Frame, header, context row and the ticker-or-banner pair. The stream views
  // draw only the frame and the banner, and were handing the transcript's rows
  // to chrome they never render.
  const readerChromeRows = isStreamView ? 1 + tailBannerRows + (!presentationFocusMode && viewAppTabs ? 1 : 0) : 7
  const estimatedTranscriptViewportRows = Math.max(
    readerRowBudget +
      // Sticky headers sit directly beneath the pane title; reclaim its inset.
      (stickyHeaders ? 1 : 0) -
      // Fullscreen removes the two-row reader frame, leaving only the compact
      // restore affordance plus the transcript's top/bottom content insets.
      (fullscreenMode ? 3 : focusMode ? 4 : readerChromeRows) -
      (fullscreenMode && !presentationFocusMode && viewAppTabs ? 1 : 0) -
      (showHorizontalTabs || showPreviewBar ? TAB_BAR_HEIGHT : 0) -
      (pinnedRowCount > 0 ? 1 : 0) -
      // Fleet strip is one header row when visible.
      (fleetStripVisible ? 1 : 0) -
      streamActionFooterRows -
      (showToolCalls ? 0 : 1) -
      // Pin Chat's live-turn status directly above its composer. Keeping this
      // outside the scrollbox prevents a short transcript from leaving the
      // spinner at the top of an otherwise empty full-height viewport.
      chatTurnStatusRows -
      // The chat-mode composer bar lives inside this same bordered box, below
      // the scrollbox, so its rows come out of the viewport budget here.
      (embeddedComposer && !composerWindowOpen && !composerHidden && !presentationHidesComposer ? composerDockHeight : 0),
    8,
  )
  const { transcriptViewportRows, activeTabIndex, runningTabKeys, tabWidth, tabOptions } = useTranscriptViewportRowsGroup({
    estimatedTranscriptViewportRows,
    selectedSessionKey,
    shownPopoverTab,
    visibleTabSessions,
    pinnedRowCount,
    sidebarSessionActivityCell,
    attentionDoneCell,
    recentlyWrittenKeysCell,
    verticalTabsWidth,
    readerAreaWidth,
    popoverTabs,
    splitPinnedKeys,
    splitPaneCount,
    teamAttention,
    coordinatorBadges,
    isPreviewMode,
    windowSurfaceMeta,
    openTabByKey,
    sessions,
    tabDisplay,
  })
  const activeStripIndexGroup = useActiveStripIndexGroup({
    shownPopoverTab,
    visibleTabSessions,
    popoverTabs,
    activeTabIndex,
    mainContentHeight,
    effectiveSurfacePanelRows,
    composerStatusBlockHeight,
    composerPopoverHeight,
    embeddedComposer,
    composerDockHeight,
    fullscreenMode,
    rightSidePanelVisible,
    composerAreaOffset,
    composerAccessoryRows,
    workspacesEnabled,
    spacesState,
    sidebarWidth,
    provider,
    sessions,
    normalizedSessionQueryCell,
    scratchFilterCell,
    settledFilterCell,
    sidebarFilteredSessionsCell,
    spaceSessionsCell,
    providerInstances,
    providerInstanceId,
    sidebarSortLabel,
    sessionSearchQueryCell,
    coordinatorHeaderCounts,
    themeMode,
    transcriptDiffNotesCell,
    transcriptDiffDraftCell,
    hoveredTranscriptDiffAnchorCell,
    activateTranscriptDiffHover,
    openScopedTranscriptDiffNote,
    sendScopedTranscriptDiffNote,
    transcriptDiffPlainCardKeysCell,
    transcriptDiffHiddenLineNumberCardKeysCell,
    transcriptDiffHiddenHunkHeaderCardKeysCell,
    transcriptDiffRowCursorByCardKeyCell,
    transcriptDiffSelectionAnchorByCardKeyCell,
    setTranscriptDiffRowCursorForCard,
    setTranscriptDiffSelectionAnchorForCard,
    setAgentToolCursorByGroupKey,
    sessionRequestRef,
    setLoadingSessions,
    providerSwitchRef,
    setError,
    providerInstanceIdRef,
    pendingInboxEditsRef,
    selectedSessionKeyRef,
    sessionsRef,
    setSessions,
    setSelectedSessionKey,
    openTabSessionsRef,
    otherSpaceProvidersRef,
    setRunningSessions,
    runningSessionsRef,
    tabsEnabledRef,
    composerTargetSessionRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    sessionDetailCacheRef,
    sessionMetadataInFlightRef,
    setContextUsageStatus,
    setTuiReportedModelByKey,
    setContextUsage,
    setSessionDetail,
  })
  const { refreshSessionMetadata, refreshSessions } = activeStripIndexGroup
  later.refreshSessions = refreshSessions

  // The composer can explicitly target another window's session. Resolve
  // metadata for that actual target
  // instead of waiting for a reader-detail load that may never happen.
  useCellEffect(
    [composerCurrentModelCell, composerModelLookupSettledCell],
    () => {
      const targetKey = composerTargetSessionIdentity
      if (!bootstrapped || !targetKey || composerCurrentModelCell.get() || composerModelLookupSettledCell.get()) return
      const target = composerTargetSessionRef.current
      if (!target || sessionKey(target) !== targetKey) return
      // The selected session's transcript is being read, which brings its model or asks for it.
      if (targetKey === selectedSessionKey && !target.isPending) return
      if (target.provider === 'claude-acp' || target.provider === 'codex-acp' || target.provider === 'acp') return
      const cached = sessionDetailCacheRef.current.get(targetKey) ?? null
      refreshSessionMetadata(target, false, cached ?? undefined, cached, false)
    },
    [bootstrapped, composerTargetSessionIdentity, refreshSessionMetadata, selectedSessionKey],
  )
  const refreshSelectedSessionDetailGroup = useRefreshSelectedSessionDetailGroup({
    sessionsByKeyRef,
    reattachedRunningKeyRef,
    runningSessionsRef,
    loadingDetailRef,
    backgroundRefreshInFlightRef,
    liveTranscriptBaselineRef,
    awaitingPersistedTurnRef,
    sessionDetailMtimeRef,
    foregroundLoadInFlightRef,
    pendingForegroundLoadRef,
    loader,
    densityRef,
    showToolCallsRef,
    sessionDetailCacheRef,
    navDetailSetAtRef,
    setSessionDetail,
    setLoadingDetail,
    selectedSessionKeyRef,
    setContextUsage,
    setContextUsageStatus,
    refreshSessionMetadata,
    setError,
    detailRequestRef,
    openTabSessionsRef,
    sessionContextUsageCacheRef,
    sessionMetadataFetchedAtRef,
    pendingLiveTextRef,
    liveTranscriptStore,
    ownsComposerStream,
    setLiveTranscriptMessages,
    liveToolIndexesRef,
    setComposerLiveText,
    setAwaitingPersistedTurn,
    sessionDetailRef,
    visibleTranscriptCards,
    jumpToTranscriptIndex,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    unreadBoundaryIndex,
    resumeMarkerKeyCell,
    transcriptIndexByKey,
    setSidebarSubagentCursor,
    railBrowse,
    sidebarEntriesCell,
    selectedSidebarEntryIndexCell,
    sidebarSubagentCursorCell,
    selectedSession,
    readCursorIndex,
    setTranscriptCursorKey,
    groupedToolView,
    resolvedExpandedKeys,
    agentToolCursorByGroupKeyCell,
    setAgentToolCursorByGroupKey,
    velocityScrollEnabled,
    velocityScrollStateRef,
    height,
    focusMode,
    searchMatchesCell,
    searchMatchIndexCell,
    setSearchMatchIndex,
    transcriptView,
    isChatLikeView,
    expandedCardKeys,
    collapsedCardKeys,
    setCollapsedCardKeys,
    setExpandedCardKeys,
    setProviderMenuIndex,
    providerInstances,
    provider,
    providerInstanceId,
    setProviderMenuOpen,
    setProviderInstances,
    themeMenuOriginRef,
    themeMode,
    setThemeMenuOpen,
    setThemeMode,
    themeSlotsRef,
    themeFollowsTerminalRef,
    setThemeFollowsTerminal,
  })
  later.refreshSelectedSessionDetail = refreshSelectedSessionDetailGroup.refreshSelectedSessionDetail

  const toggleDiff = useStableEvent((key: DiffToggle, cardKey: string) => {
    if (key === 's') {
      const next = shell.diffLayout === 'stack' ? 'split' : 'stack'
      if (shell.viewSpec.diffLayout != null) shell.setReviewLayout(next)
      else {
        shell.setDiffLayout(next)
        void writeTuiDiffLayout(next).catch((err) => setError(err instanceof Error ? err.message : 'Failed to store diff layout'))
      }
      later.showToggleOutcome('Diff layout:', next)
      return
    }
    const setter =
      key === 'v'
        ? shell.setTranscriptDiffPlainCardKeys
        : key === 'n'
          ? shell.setTranscriptDiffHiddenLineNumberCardKeys
          : shell.setTranscriptDiffHiddenHunkHeaderCardKeys
    attention.toggleTranscriptDiffCardSet(setter, cardKey)
    attention.clearTranscriptDiffSelectionForCard(cardKey)
  })
  const notice = useStableEvent((text: string) => later.showNotice('info', text))
  const transcriptDiffControls = useMemo(
    () => ({
      ...activeStripIndexGroup.transcriptDiffControls,
      footer: { toggle: toggleDiff, remove: attention.deleteTranscriptDiffNote, notice },
    }),
    [activeStripIndexGroup.transcriptDiffControls, toggleDiff, attention.deleteTranscriptDiffNote, notice],
  )

  return {
    ...activeStripIndexGroup,
    ...refreshSelectedSessionDetailGroup,
    transcriptDiffControls,
    toggleDiff,
    composerVisualLineCount,
    composerWindowVisualLineCount,
    composerWindowHeaderHeight,
    composerWindowFooterHeight,
    composerWindowEditorHeight,
    visibleTabSessions,
    showTabs,
    showHorizontalTabs,
    pinnedRowCount,
    showPreviewBar,
    chatTurnStatusRows,
    transcriptViewportRows,
    runningTabKeys,
    tabWidth,
    tabOptions,
  } as const
}
