/** @jsxImportSource @opentui/react */
// Recent windows, the workspace overview, window menus, and the composer dock's last readings.
import { useCell } from '../../cell'
import { useWorkspaceRef } from '../../workspaceContext'
import { surfaceWindowKey } from '../../windowOrder'
import { FLOATING_PANE_INDEX } from '../layoutConstants'
import { useEffect, useLayoutEffect } from 'react'
import { WINDOW_PLACES, type WindowPlace } from '../../windowPlaces'
import { useStableEvent } from '../../useStableEvent'
import type { OverviewWindow, OverviewNode } from '../../workspaceOverviewData'
import { restoreShelvedWorkspaceWindow, shelveWorkspaceWindow, applyWorkspaceWindowAction } from '../../workspaceWindowShelf'
import { moveWorkspaceWindow } from '../../workspaceWindowMove'
import { reassignShell } from '../../shellStore'
import { reassignProcess } from '../../processStore'
import { useOpenMoveWorkspaceMenuGroup } from '../slices/openMoveWorkspaceMenu'
import { useControlWindowIndexGroup } from '../slices/controlWindowIndex'
import { registerWindowBridge } from '../../windowControlBridge'
import type { WindowLayoutAction } from '../../WindowLayoutPicker'
import { useKeyboard, flushSync } from '@opentui/react'
import { isRailStep } from '../railBrowse'
import { isShiftedKey, isCtrlKey, isCtrlShiftKey, isAltKey } from '../../shortcutKeys'
import { handleTurnOutlineKey } from '../turnOutline'
import { handleWindowControlKeys } from '../keys/windowControlKeys'
import { agentToolCardsFor, agentToolCardIsExpanded, nestedAgentToolDisplay } from '../transcriptRows'
import { handleModalDialogKeys } from '../keys/dialogKeys'
import { handleOverlayAndMenuKeys } from '../keys/overlayKeys'
import { handleAskAndShortcutKeys } from '../keys/askKeys'
import { handleComposerKeys } from '../keys/composerKeys'
import { inspectable, useInspect } from '../../inspection'
import { handleGlobalChordKeys } from '../keys/globalChordKeys'
import { handleSidebarKeys } from '../keys/sidebarKeys'
import { sessionKey, isCollapsedByDefaultProject } from '../sessionList'
import type { SidebarEntry } from '../types'
import { isDateBucketCollapsedByDefault } from '../../../../lib/sessionSidebarModel'
import { handleWindowAndTabKeys } from '../keys/windowTabKeys'
import { handleReaderKeys } from '../keys/readerKeys'
import { handleLetterShortcutKeys } from '../keys/letterShortcuts'
import { useStatusLabelGroup } from '../slices/statusLabel'
import { useComposerDockStatsForGroup } from '../slices/composerDockStatsFor'
import { useSubmitComposerFromDockGroup } from '../slices/submitComposerFromDock'
import { TRANSCRIPT_VIEW_LABELS } from '../commands'
import { useTranscriptWindowChromeHost } from '../../windowChrome'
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
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { SidebarRows } from './sidebarRows'
import type { ComposerSending } from './sending'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginHost } from './pluginCommands'
import type { PluginServices } from './services'
import type { WindowMoves } from './arrangement'
import type { WindowFocus } from './focus'
import type { KeyRouting } from './keys'
import type { Later } from './later'

export type WindowOverview = ReturnType<typeof useWindowOverview>

export function useWindowOverview({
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
  views,
  sessionActions,
  creation,
  sidebarRows,
  sending,
  position,
  presentation,
  layouts,
  surfaces,
  pluginCommands,
  services,
  arrangement,
  focus,
  keys,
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
  views: ViewSettings
  sessionActions: SessionActions
  creation: SessionCreation
  sidebarRows: SidebarRows
  sending: ComposerSending
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  surfaces: SurfaceWindows
  pluginCommands: PluginHost
  services: PluginServices
  arrangement: WindowMoves
  focus: WindowFocus
  keys: KeyRouting
  later: Later
}) {
  const { selectedSessionKey, windowAttention } = props
  const {
    workspaceContext,
    workspaceId,
    workspaceCwd,
    workspacesEnabled,
    toggleWorkspaces,
    workspaceLaunched,
    setWorkspaceLaunched,
    setWorkspaceHasSession,
    spacesMenuOpenCell,
    spacesKeyRef,
    openSpaces,
    renderer,
    provider,
    providerInstances,
    density,
    setDensity,
    diffLayout,
    transcriptDiffNotesCell,
    setTranscriptDiffNotes,
    transcriptDiffDraftCell,
    setTranscriptDiffDraft,
    transcriptDiffHiddenHunkHeaderCardKeysCell,
    transcriptDiffRowCursorByCardKeyCell,
    transcriptDiffSelectionAnchorByCardKeyCell,
    setTranscriptDiffSelectionAnchorByCardKey,
    agentToolCursorByGroupKeyCell,
    transcriptView,
    viewAppTabs,
    isScrollbackView,
    isStreamView,
    viewDraft,
    activeCustomView,
    viewSpec,
    embeddedComposer,
    transcriptWidth,
    setTranscriptWidth,
    focusMode,
    setFocusMode,
    stickyHeaders,
    setStickyHeaders,
    lightweightWindows,
    setLightweightWindows,
    windowPresentation,
    fullscreenMode,
    railVisible,
    setRailVisible,
    tabsEnabled,
    setTabsEnabled,
    splitPaneCount,
    setSplitPaneCount,
    setSplitPinnedKeys,
    splitOrientation,
    setSplitReaderShare,
    splitArrangement,
    splitReaderLast,
    setWindowSplitTree,
    treeDividerCheckpointedRef,
    treeDividerActivePathRef,
    windowPickerOpen,
    setWindowPickerOpen,
    windowSwitcherOpenCell,
    setWindowSwitcherOpen,
    overviewPendingTarget,
    setOverviewPendingTarget,
    windowBroadcastOpenCell,
    setWindowBroadcastOpen,
    windowSurfacePeek,
    windowSwitcherKeyRef,
    windowBroadcastKeyRef,
    windowSurfaces,
    setWindowSurfaces,
    windowSurfaceMeta,
    popoverTabs,
    shownPopoverTab,
    width,
    height,
    engineeringKeyRef,
    pendingSurfaceFocusRef,
    setWindowOrder,
    parkedWindowKeysRef,
    windowSurfaceKeysRef,
    windowSurfaceCaptureRef,
    windowControlMode,
    setWindowControlMode,
    windowResizeGroupRef,
    windowResizeCheckpointRef,
    contextMenuCell,
    setContextMenu,
    contextMenuKeyHandlerRef,
    windowPickerKeyHandlerRef,
    setSplitSecondaryShare,
    setSplitBottomShare,
    setSplitWeights,
    splitChordPendingCell,
    setSplitChordPending,
    chordHelpCell,
    setChordHelp,
    commandChordPendingCell,
    setCommandChordPending,
    splitFocusIndex,
    setSplitFocusIndex,
    composerPreparingTargetKey,
    splitPaneHandlesRef,
  } = shell
  const {
    setShowToolCalls,
    sidebarSort,
    sidebarView,
    setSidebarView,
    setTaskPanelExpanded,
    surfacePanelOpen,
    setSurfacePanelOpen,
    surfacePanelFocused,
    setSurfacePanelFocused,
    setSurfacePanelWidth,
    setSurfacePanelRows,
    setSurfacePanelExpanded,
    surfacePanel,
    surfacePanelKeyHandlerRef,
    surfacePluginKeyRef,
    surfacePluginKeyCaptureRef,
    showToolCalls,
    railBrowse,
    browsedKeyCell,
  } = selection
  const {
    loadingSessions,
    errorCell,
    setError,
    focusedPane,
    setFocusedPane,
    providerMenuOpenCell,
    themeMenuOpen,
    transcriptViewMenuOpenCell,
    commandPaletteOpenCell,
    setCommandPaletteOpen,
    commandPalette,
    exitConfirmOpenCell,
    folderPickerKeyHandlerRef,
    newSessionModalOpen,
    setNewSessionModalOpen,
    setNewSessionCwd,
    folderPickerForNewSession,
    newSessionKeyHandlerRef,
    pluginOverlay,
    setPluginOverlay,
    pluginManagerOpenCell,
    pluginManagerKeyHandlerRef,
    disabledPlugins,
    pluginOverlayKeyHandlerRef,
    routeComposerToBridge,
    routeComposerToIde,
    attentionOpen,
    setAttentionOpen,
    attentionKeyHandlerRef,
    worktreeModalOpen,
    setWorktreeModalOpen,
    setWorktreeDraft,
    worktreeConfirm,
    setFleetStripEnabled,
    setFleetPage,
    fileHistoryPath,
    fileHistoryKeyHandlerRef,
    taskPanelOpen,
    setTaskPanelOpen,
    taskPanelTabCell,
    setTaskPanelTab,
    searchMode,
    setSearchMode,
    searchQueryCell,
    searchMatchIndexCell,
    sessionSearchMode,
    setSessionSearchMode,
    setSessionSearchQuery,
    expandedCardKeys,
    collapsedCardKeys,
    fleetStripEnabled,
    followTail,
    pendingNewCountCell,
    contextUsageCell,
    contextUsageStatusCell,
    renameSessionKeyCell,
    setRenameSessionKey,
    setRenameDraft,
    composerActive,
    setComposerActive,
    composerWindowOpen,
    setComposerWindowOpen,
    composerHidden,
    setComposerHidden,
    composerDraftState,
    composerDraft,
    setComposerDraft,
    composerMentionCell,
    setComposerMention,
    composerMentionResultsCell,
    setComposerMentionResults,
    composerMentionIndex,
    setComposerMentionIndex,
    setComposerMentionDismissedStart,
    composerMentionAttachments,
    composerPromptParts,
    composerStashCell,
    composerStashOpenCell,
    setComposerStashOpen,
    composerRewindItemsCell,
    setComposerRewindItems,
    composerRewindIndex,
    setComposerRewindIndex,
    composerStashIndex,
    setComposerStashIndex,
    composerSlashIndex,
    setComposerSlashIndex,
    setComposerSlashDismissed,
    composerHistoryOpenCell,
    setComposerHistoryOpen,
    composerHistoryIndex,
    setComposerHistoryIndex,
    composerSendState,
    composerSendStartedAt,
    interruptPressActiveCell,
    setInterruptPressActive,
    interruptPressTimeoutRef,
    pendingPermissions,
    permissionActionLoadingCell,
    permissionOptionIndexCell,
    setPermissionOptionIndex,
    resolvePermissionOptionIndex,
    movePermissionOptionIndex,
    reattachedRunning,
    questionFocusIndexCell,
    setQuestionFocusIndex,
    questionOptionIndexCell,
    setQuestionOptionIndex,
    setQuestionSelections,
    questionFreeformAnswersCell,
    setQuestionFreeformAnswers,
    questionFreeformEditingCell,
    setQuestionFreeformEditing,
    composerQueueDurableCell,
    livePromptSuggestionCell,
    setLivePromptSuggestion,
    setComposerEnableWorkflow,
    setTuiCopilotContextTierByKey,
    modelPickerOpenCell,
    setModelPickerOpen,
    modelPicker,
    historyIndexCell,
    setHistoryIndex,
    thinkingModeCell,
    setThinkingMode,
    composerAccessories,
    composerTextareaRef,
    themeMenuKeyHandlerRef,
    worktreeKeyHandlerRef,
    teammatesKeyHandlerRef,
    windowedPopoverKinds,
    teammatesModalOpen,
    remoteCoordinatorTargetCell,
    remoteCoordinatorKeyHandlerRef,
    composerFocusBlocked,
  } = interaction
  const inspect = useInspect()
  const { theme, composerSyntaxStyle, densityState, presentationFocusMode, showRail, effectiveFocus, clearClosedSession, selectedSession, hasPrimaryFrame } =
    lifecycle
  const {
    openTranscriptDiffNote,
    deleteTranscriptDiffNote,
    setTranscriptDiffRowCursorForCard,
    selectedSessionTarget,
    committedSessionKey,
    composerTargetSession,
    composerTargetSessionIdentity,
    activeQueuedComposerSends,
    sentHistoryCell,
    composerHistoryScopeLabelCell,
    canUseChannelBridge,
    canUseIdeBridge,
    attentionNeedsInputCount,
    fleetStripVisible,
    fleetPageCount,
    fleetStripSegmentsCell,
    composerProvider,
    composerConfig,
    composerExample,
    composerAccentColor,
  } = attention
  const { groupedToolView, visibleTranscriptCards, selectedWindowHandleRef, jumpToTranscriptIndex } = transcript
  const {
    revealInOtherWorkspace,
    toggleHideScratch,
    railSectionsOn,
    cycleRailSection,
    toggleSidebarSort,
    resolvedExpandedKeys,
    normalizedSearchQueryCell,
    searchMatchesCell,
    readCursorIndex,
    readerTitle,
    readerModel,
    gitRepoCwd,
    syntaxStyle,
    setCollapsedSubagentParents,
    setSubagentTranscriptSelection,
    childrenByParentIdCell,
    sidebarFolderBySessionRef,
    setCollapsedDateGroupKeys,
    toggleDateGroup,
    sidebarEntriesCell,
    sidebarSubagentCursorCell,
    selectedSidebarEntryIndexCell,
    moveCoordinatorSelection,
    jumpCoordinatorSelection,
    openSelectedCoordinatorAgent,
  } = rail
  const {
    composerDraftShapeRef,
    presentationHidesComposer,
    composerDockHeight,
    composerDockTextareaHeight,
    composerPromptIcon,
    composerKnobSegmentsCell,
    composerLocationSegmentsCell,
    stripStatRowCell,
    buildComposerStatsSegments,
    composerWaitingSuffixCell,
    composerWaitingStatusSeedCell,
    composerSlashOpen,
    composerSlashCell,
    engageComposer,
    composerSlashHint,
    sendTranscriptDiffNoteToComposer,
    displayAttachments,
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
    visibleComposerSending,
    visibleAwaitingPersistedTurn,
    visibleRunningToolCountCell,
    composerWaitingOnUser,
    turnRunningForComposer,
    composerKeysTargetTurn,
    statusBarInDock,
    surfacePanelVisible,
    surfacePanelAtBottom,
    surfacePanelMaxRows,
    surfacePanelMaxWidth,
    readerAreaWidth,
    splitCandidateSessions,
    splitPinnedSessions,
    orderedWindowKeys,
    windowZoom,
  } = composer
  const {
    primaryLeaf,
    reconciledSplitTree,
    splitTreeLimits,
    popoverHostSlot,
    windowNumberOffset,
    treeGeometry,
    windowAreaHeight,
    fittedWindows,
    visibleSplitPaneCount,
    fittedWindowKeys,
    windowItems,
    floatingKey,
    liveWindowStacks,
    floatingItem,
    windowStackFor,
    windowItemKey,
    selectedWindowIndex,
    focusedWindowItem,
    closeWindowSessionTab,
    popoverTabFocused,
    focusedWindowSurface,
    focusedWindowSurfaceKind,
    windowTargets,
    windowNeedsInputKeys,
    rightPaneWidth,
    splitPaneRunningKeys,
    composerDockTextareaWidth,
    composerWindowWidth,
    composerWindowContentWidth,
  } = geometry
  const {
    composerVisualLineCount,
    composerWindowVisualLineCount,
    visibleTabSessions,
    showTabs,
    chatTurnStatusRows,
    transcriptViewportRows,
    activeStripIndex,
    tabStripLength,
    refreshSessions,
    refreshSelectedSessionDetail,
    jumpToTranscriptTail,
    jumpToUnreadBoundary,
    jumpToResumeMarker,
    focusSidebarEntry,
    moveSelection,
    moveCursor,
    moveAgentToolCursor,
    velocityScrollStep,
    moveViewport,
    jumpToMatchingCard,
    jumpToSearchMatch,
    toggleExpansion,
    openProviderMenu,
    closeProviderMenu,
    openThemeMenu,
  } = reader
  const {
    openTranscriptViewMenu,
    closeTranscriptViewMenu,
    viewStudioKeyHandlerRef,
    handleViewMenuKey,
    toggleLightweightWindows,
    confirmExit,
    requestExit,
    cancelExit,
    openModelPicker,
    closeCommandPalette,
    availablePaletteCommands,
  } = views
  const {
    cycleClaudeComposerPermissionMode,
    cancelComposerSend,
    backgroundComposerTasks,
    respondToTuiPermission,
    respondToTuiPlan,
    toggleTuiQuestionOption,
    submitTuiQuestion,
    jumpToNextAttention,
    jumpToFleetEntry,
    openCoordinationBoard,
  } = sessionActions
  const { composerStatusHoverCell, setComposerStatusHover, hoverComposerStatus, clickComposerStatus, openNewSessionModal, pendingForkSendRef, rewindToPrompt } =
    creation
  const { commitRename } = sidebarRows
  const { sendComposerMessage, popNewestQueuedComposerSend, clearQueuedComposerSends } = sending
  const { promotePreviewToTab, footerSegmentsCell, composerIdleFooterHint, resizeSidebar, resizeTaskPanel, showNotice, toggleSelectedSessionSettled } = position
  const {
    openSelectedAsyncQuestionsOrFold,
    toggleSurfacePanelPlacement,
    showToggleOutcome,
    restoreWindowPresentation,
    toggleFullscreenMode,
    rememberComposerCursor,
    openComposerWindow,
    toggleComposerWindow,
    toggleComposerHidden,
    toggleVoice,
    pasteSystemClipboardToComposer,
    selectComposerStashEntry,
    commitComposerStashEntry,
    copySelectedMessage,
    replySelectedMessage,
    toggleBookmarkForCursor,
    jumpToBookmark,
    toggleComposerBridgeRoute,
    checkpointWindowLayout,
  } = presentation
  const { undoWindowLayout, redoWindowLayout, rememberClosedWindow, reopenClosedWindow, addSplitPane, closeSplitPane } = layouts
  const {
    openSurfaceWindow,
    returningPopoverRef,
    closeSurfaceWindow,
    windowSurfaceTitle,
    setPopoverOpen,
    openPopoverKind,
    openPopoverWindow,
    openPopoverInNewTab,
    openPopoverTab,
    closePopoverTab,
    popoverTabToFullScreen,
    popoverTabToWindow,
    openPopoverTabMoveMenu,
    selectStripIndex,
  } = surfaces
  const { runPluginCommand, runPluginCommandId, toggleVelocityScroll } = pluginCommands
  const { closePluginOverlay, openEditorAt, returnPopoverWindow } = services
  const {
    moveSurfaceToPanel,
    cycleWindowLayout,
    applyWindowLayout,
    commitWindowKeys,
    windowKeyTitle,
    stepWindowTab,
    closeWindowTab,
    breakOutWindowTab,
    tabFocusedWindow,
    floatWindowKey,
    closeFloatingWindow,
    toggleFloatingFocused,
    cancelPointerGesture,
    rectOf,
    toggleSplitPanes,
    rotateSplitOrientation,
  } = arrangement
  const {
    resizeSplitReader,
    focusSplitPane,
    focusReaderFromSplit,
    cycleSplitFocus,
    tabFromSplitPane,
    tabFromRail,
    toggleWindowZoom,
    resizeSecondaryDivider,
    resizeFocusedWindow,
    swapWindowInDirection,
    focusWindowInDirection,
    composeToSplitPaneSession,
    openSplitPaneOverlay,
    openFocusedSplitPane,
    cycleSplitPaneSession,
    jumpToNextWindowAttention,
    pickWindowTarget,
  } = focus
  const { rootKeyHandlerRef, runChordHelpRow, executeCommandPalette } = keys

  // Focus history is read by a command and by the open switcher. Recording
  // a visit should not schedule a second render of the entire workspace.
  const recentWindowsOnlyCell = useCell(false),
    setRecentWindowsOnly = recentWindowsOnlyCell.set
  later.setRecentWindowsOnly = setRecentWindowsOnly
  const windowFocusTrail = useWorkspaceRef<string[]>('windowFocusTrail', [])
  const currentVisitKey =
    splitFocusIndex === null
      ? shownPopoverTab
        ? surfaceWindowKey(shownPopoverTab)
        : null
      : splitFocusIndex === FLOATING_PANE_INDEX
        ? floatingKey
        : windowItems[splitFocusIndex]
          ? windowItemKey(windowItems[splitFocusIndex]!)
          : null
  useEffect(() => {
    if (!currentVisitKey) return
    const trail = windowFocusTrail.current
    if (trail[0] !== currentVisitKey) windowFocusTrail.current = [currentVisitKey, ...trail.filter((key) => key !== currentVisitKey)].slice(0, 32)
    workspaceContext.controller.preferences.set<Array<{ workspaceId: string; target: string }>>('recentWindowVisits', (previous = []) =>
      previous[0]?.workspaceId === workspaceId && previous[0]?.target === currentVisitKey
        ? previous
        : [
            { workspaceId, target: currentVisitKey },
            ...previous.filter((visit) => visit.workspaceId !== workspaceId || visit.target !== currentVisitKey),
          ].slice(0, 50),
    )
  }, [currentVisitKey, workspaceId, windowFocusTrail, workspaceContext.controller])
  const focusPreviousWindow = useStableEvent(() => {
    const previous = windowFocusTrail.current.find((key) => key !== currentVisitKey && controlWindowIndex(key) !== undefined)
    if (previous) focusControlWindow(previous)
    else showNotice('info', 'No previous visible pane')
  })
  later.focusPreviousWindow = focusPreviousWindow
  const openRecentWindows = useStableEvent(() => {
    setRecentWindowsOnly(true)
    setWindowSwitcherOpen(true)
  })
  later.openRecentWindows = openRecentWindows

  const overviewTargets = new Map(windowTargets.map((target) => [target.key, target]))
  const describeOverviewWindow = (key: string, tab = false): OverviewWindow => {
    const target = overviewTargets.get(key)
    const mark = windowAttention.get(key)
    const visible = windowPresentation
      ? windowPresentation.target === key
      : shownPopoverTab && key === surfaceWindowKey(shownPopoverTab)
        ? windowZoom === null || windowZoom === 'reader'
        : key === floatingKey || (fittedWindowKeys.includes(key) && (windowZoom === null || fittedWindowKeys.indexOf(key) === windowZoom))
    return {
      key,
      title: target?.title ?? windowKeyTitle(key),
      detail: tab ? `tab · ${target?.detail ?? ''}` : (target?.detail ?? 'window'),
      hidden: !visible,
      badge: windowNeedsInputKeys.has(key) ? '?' : mark?.error ? '!' : mark?.unread ? '●' : undefined,
      tabs: tab ? undefined : liveWindowStacks.find((stack) => stack.includes(key))?.map((member) => describeOverviewWindow(member, true)),
    }
  }
  const overviewSignature = JSON.stringify([
    ...popoverTabs.map((id) => describeOverviewWindow(surfaceWindowKey(id))),
    ...orderedWindowKeys.map((key) => describeOverviewWindow(key)),
    ...(floatingKey ? [describeOverviewWindow(floatingKey)] : []),
  ])
  useEffect(() => {
    workspaceContext.runtime.set('windowOverviewWindows', JSON.parse(overviewSignature))
  }, [workspaceContext.runtime, overviewSignature])
  // Where each window is, for the overview's map: taken when it opens, and when this workspace is left.
  const notePlaces = useStableEvent(() => {
    const area = shell.windowAreaRef.current
    if (!area?.width || !area.height) return
    const places = [...new Set([...popoverTabs.map(surfaceWindowKey), ...orderedWindowKeys, ...(floatingKey ? [floatingKey] : [])])].flatMap<WindowPlace>(
      (key) => {
        const at = controlWindowIndex(key)
        const rect = at === undefined ? null : rectOf(at === null ? 'transcript-reader' : at === FLOATING_PANE_INDEX ? 'floating-window' : `split-pane:${at}`)
        if (!rect?.width || !rect.height) return []
        const share = (value: number) => Math.max(0, Math.min(1, value))
        return [
          {
            key,
            left: share((rect.x - area.x) / area.width),
            top: share((rect.y - area.y) / area.height),
            right: share((rect.x + rect.width - area.x) / area.width),
            bottom: share((rect.y + rect.height - area.y) / area.height),
          },
        ]
      },
    )
    if (places.length) workspaceContext.runtime.set(WINDOW_PLACES, places)
  })
  useEffect(
    () =>
      windowSwitcherOpenCell.subscribe(() => {
        if (windowSwitcherOpenCell.get()) notePlaces()
      }),
    [windowSwitcherOpenCell],
  )
  useLayoutEffect(() => () => notePlaces(), [])
  const pickOverviewNode = useStableEvent((node: OverviewNode) => {
    setWindowSwitcherOpen(false)
    const space = workspaceContext.controller.getSnapshot().spaces.find((space) => space.id === node.spaceId)
    const workspace = space?.workspaces.find((workspace) => workspace.id === node.workspaceId)
    if (workspace && node.target) {
      if (node.shelved) {
        try {
          restoreShelvedWorkspaceWindow(workspaceContext.controller, workspace.id, node.target)
        } catch (error) {
          showNotice('error', error instanceof Error ? error.message : String(error))
        }
      } else if (workspace.id === workspaceId) {
        // Resolve same-workspace picks immediately. The pending-target effect is
        // for workspace switches, where the destination's window tree must mount first.
        pickWindowTarget(node.target)
      } else workspaceContext.controller.runtime(workspace).set('windowOverviewPendingTarget', node.target)
    }
    workspaceContext.controller.activate(node.spaceId, node.workspaceId)
  })
  const shelfOverviewWindow = useStableEvent((node: OverviewNode) => {
    if (!node.workspaceId || !node.target) return
    try {
      shelveWorkspaceWindow(workspaceContext.controller, node.workspaceId, node.target)
      showNotice('info', `${node.title} · moved to shelf`)
    } catch (error) {
      showNotice('error', error instanceof Error ? error.message : String(error))
    }
  })
  const shelfOverviewWindows = useStableEvent((nodes: OverviewNode[]) => {
    try {
      const targets = nodes.filter((node) => node.workspaceId && node.target && !node.shelved)
      for (const node of targets) shelveWorkspaceWindow(workspaceContext.controller, node.workspaceId!, node.target!)
      if (targets.length) showNotice('info', `${targets.length} windows · moved to shelf`)
    } catch (error) {
      showNotice('error', error instanceof Error ? error.message : String(error))
    }
  })
  const restoreOverviewWindows = useStableEvent((nodes: OverviewNode[]) => {
    try {
      const targets = nodes.filter((node) => node.workspaceId && node.target && node.shelved)
      for (const node of targets) restoreShelvedWorkspaceWindow(workspaceContext.controller, node.workspaceId!, node.target!)
      if (targets.length) showNotice('info', `${targets.length} windows · restored from shelf`)
    } catch (error) {
      showNotice('error', error instanceof Error ? error.message : String(error))
    }
  })
  const applyOverviewWindowAction = useStableEvent((action: 'tab' | 'float' | 'close' | 'move', nodes: OverviewNode[], destinationWorkspaceId?: string) => {
    const sourceId = nodes[0]?.workspaceId
    const targets = [...new Set(nodes.flatMap((node) => (node.target ? [node.target] : [])))]
    if (!sourceId || targets.length === 0) return
    try {
      if (action === 'move') {
        if (!destinationWorkspaceId) throw new Error('Choose a destination workspace')
        for (const target of targets) {
          const result = moveWorkspaceWindow(workspaceContext.controller, sourceId, destinationWorkspaceId, target, true)
          for (const id of result.resourceIds) {
            reassignShell(id, sourceId, destinationWorkspaceId)
            reassignProcess(id, sourceId, destinationWorkspaceId)
          }
        }
      } else {
        applyWorkspaceWindowAction(workspaceContext.controller, sourceId, targets, action)
      }
      const destination = action === 'move' ? destinationWorkspaceId! : sourceId
      const space = workspaceContext.controller.getSnapshot().spaces.find((group) => group.workspaces.some((item) => item.id === destination))
      workspaceContext.controller.activate(space?.id ?? workspaceContext.space.id, destination)
      showNotice(
        'info',
        `${targets.length} windows · ${action === 'move' ? 'moved together' : action === 'tab' ? 'grouped as tabs' : action === 'float' ? 'floated' : 'closed'}`,
      )
    } catch (error) {
      showNotice('error', error instanceof Error ? error.message : String(error))
    }
  })
  useEffect(() => {
    if (!overviewPendingTarget) return
    if (overviewTargets.has(overviewPendingTarget)) {
      pickWindowTarget(overviewPendingTarget)
      setOverviewPendingTarget(null)
    }
  }, [overviewPendingTarget, overviewSignature, workspaceId])
  const openMoveWorkspaceMenuGroup = useOpenMoveWorkspaceMenuGroup({
    width,
    setWindowSwitcherOpen,
    workspaceContext,
    showNotice,
    setContextMenu,
    splitFocusIndex,
    orderedWindowKeys,
    windowZoom,
    fullscreenMode,
    visibleSplitPaneCount,
    rectOf,
    splitCandidateSessions,
    parkedWindowKeysRef,
    windowSurfaces,
    popoverTabs,
    fittedWindows,
    readerAreaWidth,
    windowAreaHeight,
    splitOrientation,
    splitReaderLast,
    reconciledSplitTree,
    primaryLeaf,
    popoverHostSlot,
    splitTreeLimits,
    checkpointWindowLayout,
    setWindowSplitTree,
    setWindowOrder,
    splitPinnedSessions,
    splitPaneCount,
    setSplitPinnedKeys,
    setSplitPaneCount,
    setWindowSurfaces,
    pendingSurfaceFocusRef,
    setSurfacePanelFocused,
    setFocusedPane,
    setSplitFocusIndex,
    treeGeometry,
    treeDividerActivePathRef,
    treeDividerCheckpointedRef,
    pluginOverlay,
    attentionOpen,
    fileHistoryPath,
    gitRepoCwd,
    teammatesModalOpen,
    windowedPopoverKinds,
    pendingPermissions,
    contextMenuCell,
    windowPickerOpen,
    windowSwitcherOpenCell,
    windowBroadcastOpenCell,
    spacesMenuOpenCell,
    exitConfirmOpenCell,
    worktreeConfirm,
    worktreeModalOpen,
    remoteCoordinatorTargetCell,
    commandPaletteOpenCell,
    newSessionModalOpen,
    providerMenuOpenCell,
    modelPickerOpenCell,
    themeMenuOpen,
    transcriptViewMenuOpenCell,
    renameSessionKeyCell,
    composerHistoryOpenCell,
    composerStashOpenCell,
    searchMode,
    sessionSearchMode,
    folderPickerForNewSession,
    pluginManagerOpenCell,
    transcriptDiffDraftCell,
    chordHelpCell,
    windowResizeGroupRef,
    windowResizeCheckpointRef,
    setWindowControlMode,
  })
  const {
    openMoveWorkspaceMenu,
    splitFocusedWindow,
    controlMenuTargetCell,
    setControlMenuTarget,
    windowControlsBlocked,
    endWindowResizeGroup,
    leaveWindowControls,
    resizeTreeWindow,
  } = openMoveWorkspaceMenuGroup
  later.openMoveWorkspaceMenu = openMoveWorkspaceMenu
  later.splitFocusedWindow = splitFocusedWindow
  later.resizeTreeWindow = resizeTreeWindow
  useEffect(() => {
    if (windowControlsBlocked) {
      leaveWindowControls()
      setSplitChordPending(false)
      setCommandChordPending(false)
      if (pendingPermissions.length) {
        setContextMenu(null)
        setControlMenuTarget(null)
      }
    }
  }, [windowControlsBlocked, windowControlMode, pendingPermissions.length])
  useEffect(() => {
    leaveWindowControls()
    setControlMenuTarget(null)
    setContextMenu(null)
  }, [workspaceId])
  useEffect(() => {
    if (windowControlMode !== 'identify') return
    const timer = setTimeout(() => setWindowControlMode(null), 3000)
    return () => clearTimeout(timer)
  }, [windowControlMode])
  const controlWindowIndexGroup = useControlWindowIndexGroup({
    shownPopoverTab,
    floatingKey,
    windowItems,
    windowItemKey,
    splitFocusIndex,
    selectedSessionKey,
    focusedWindowItem,
    renderer,
    rectOf,
    width,
    height,
    popoverHostSlot,
    windowSurfaceTitle,
    visibleSplitPaneCount,
    windowNumberOffset,
    windowKeyTitle,
    floatingItem,
    windowPresentation,
    windowZoom,
    windowSurfacePeek,
    setSurfacePanelFocused,
    setFocusedPane,
    focusReaderFromSplit,
    focusSplitPane,
    endWindowResizeGroup,
    windowControlMode,
    leaveWindowControls,
    pendingPermissions,
    windowControlsBlocked,
    contextMenuCell,
    commandPaletteOpenCell,
    setContextMenu,
    setControlMenuTarget,
    setChordHelp,
    setSplitChordPending,
    setCommandChordPending,
    setWindowControlMode,
    windowResizeGroupRef,
    closePopoverTab,
    tabFocusedWindow,
    floatWindowKey,
    openPopoverTabMoveMenu,
    openMoveWorkspaceMenu,
    workspaceId,
    toggleFullscreenMode,
    toggleWindowZoom,
    resizeFocusedWindow,
    resizeSecondaryDivider,
    checkpointWindowLayout,
    reconciledSplitTree,
    setWindowSplitTree,
    setSplitReaderShare,
    setSplitSecondaryShare,
    setSplitBottomShare,
    setSplitWeights,
    splitArrangement,
    splitReaderLast,
    undoWindowLayout,
    swapWindowInDirection,
    breakOutWindowTab,
    toggleFloatingFocused,
    windowStackFor,
    closeWindowTab,
    closeFloatingWindow,
    closeSurfaceWindow,
    closeSplitPane,
    setWindowPickerOpen,
    splitFocusedWindow,
    selectedWindowIndex,
    selectedSession,
    treeGeometry,
    fittedWindows,
    showNotice,
    popoverTabToWindow,
    popoverTabToFullScreen,
    returnPopoverWindow,
    windowSurfaceMeta,
    returningPopoverRef,
    openPopoverTab,
    openPopoverInNewTab,
    setPopoverOpen,
    moveSurfaceToPanel,
    openSurfaceWindow,
    orderedWindowKeys,
    commitWindowKeys,
    rememberClosedWindow,
    clearClosedSession,
    lightweightWindows,
    setLightweightWindows,
  })
  const {
    controlWindowIndex,
    focusedControlKey,
    readControlWindows,
    focusControlWindow,
    pickControlWindow,
    enterWindowControls,
    runWindowControlAction,
    openWindowControlMenu,
  } = controlWindowIndexGroup
  later.focusedControlKey = focusedControlKey
  later.enterWindowControls = enterWindowControls
  later.openWindowControlMenu = openWindowControlMenu
  // The window menu's own actions, for `brumby terminal windows|window` (windowControlBridge.ts).
  useEffect(() => {
    registerWindowBridge({
      list: () => readControlWindows().map(({ number, key, title, focused }) => ({ number, key, title, focused })),
      act: (key, action) => controlWindowIndex(key) !== undefined && (runWindowControlAction(key, action), true),
      arrange: (arrangement) => applyWindowLayout(arrangement as WindowLayoutAction),
    })
    return () => registerWindowBridge(null)
  }, [readControlWindows, controlWindowIndex, runWindowControlAction, applyWindowLayout])
  useEffect(() => {
    const contextMenu = contextMenuCell.get()
    const controlMenuTarget = controlMenuTargetCell.get()
    if (!contextMenu) {
      if (controlMenuTarget) setControlMenuTarget(null)
      return
    }
    if (controlMenuTarget && controlWindowIndex(controlMenuTarget) === undefined) {
      setContextMenu(null)
      setControlMenuTarget(null)
    }
  })

  useKeyboard(
    (rootKeyHandlerRef.current = (key) => {
      // A key that acts on the highlighted session needs it selected, and the handler that render makes.
      if (key.eventType !== 'release' && browsedKeyCell.get() && !isRailStep(key) && flushSync(railBrowse.settle)) {
        rootKeyHandlerRef.current?.(key)
        return
      }
      const sentHistory = sentHistoryCell.get()
      const interruptPressActive = interruptPressActiveCell.get()
      const commandChordPending = commandChordPendingCell.get(),
        splitChordPending = splitChordPendingCell.get(),
        livePromptSuggestion = livePromptSuggestionCell.get(),
        searchMatches = searchMatchesCell.get(),
        normalizedSearchQuery = normalizedSearchQueryCell.get()
      const renameSessionKey = renameSessionKeyCell.get(),
        sidebarSubagentCursor = sidebarSubagentCursorCell.get(),
        sidebarEntries = sidebarEntriesCell.get(),
        childrenByParentId = childrenByParentIdCell.get(),
        selectedSidebarEntryIndex = selectedSidebarEntryIndexCell.get()
      const composerMention = composerMentionCell.get(),
        composerHistoryOpen = composerHistoryOpenCell.get(),
        composerStashOpen = composerStashOpenCell.get(),
        composerMentionResults = composerMentionResultsCell.get(),
        composerRewindItems = composerRewindItemsCell.get(),
        composerStash = composerStashCell.get()
      const transcriptViewMenuOpen = transcriptViewMenuOpenCell.get(),
        spacesMenuOpen = spacesMenuOpenCell.get(),
        exitConfirmOpen = exitConfirmOpenCell.get(),
        remoteCoordinatorTarget = remoteCoordinatorTargetCell.get(),
        contextMenu = contextMenuCell.get(),
        windowSwitcherOpen = windowSwitcherOpenCell.get(),
        windowBroadcastOpen = windowBroadcastOpenCell.get(),
        pluginManagerOpen = pluginManagerOpenCell.get(),
        chordHelp = chordHelpCell.get(),
        providerMenuOpen = providerMenuOpenCell.get(),
        modelPickerOpen = modelPickerOpenCell.get(),
        commandPaletteOpen = commandPaletteOpenCell.get(),
        transcriptDiffDraft = transcriptDiffDraftCell.get(),
        taskPanelTab = taskPanelTabCell.get(),
        transcriptDiffHiddenHunkHeaderCardKeys = transcriptDiffHiddenHunkHeaderCardKeysCell.get(),
        transcriptDiffRowCursorByCardKey = transcriptDiffRowCursorByCardKeyCell.get(),
        transcriptDiffSelectionAnchorByCardKey = transcriptDiffSelectionAnchorByCardKeyCell.get(),
        transcriptDiffNotes = transcriptDiffNotesCell.get()
      const agentToolCursorByGroupKey = agentToolCursorByGroupKeyCell.get(),
        thinkingMode = thinkingModeCell.get(),
        permissionActionLoading = permissionActionLoadingCell.get(),
        questionFocusIndex = questionFocusIndexCell.get(),
        questionFreeformEditing = questionFreeformEditingCell.get(),
        questionOptionIndex = questionOptionIndexCell.get(),
        questionFreeformAnswers = questionFreeformAnswersCell.get(),
        permissionOptionIndex = permissionOptionIndexCell.get(),
        historyIndex = historyIndexCell.get()
      if (key.eventType === 'release') return
      const sequence = key.sequence || ''
      const isShifted = (char: string): boolean => isShiftedKey(key, char)
      const isCtrl = (char: string): boolean => isCtrlKey(key, char)
      const isCtrlShift = (char: string): boolean => isCtrlShiftKey(key, char)
      const isKeyRepeat = key.eventType === 'repeat' || key.repeated === true
      const isModelEffortShortcut = isAltKey(key, 'm') || sequence === 'µ'
      const handled = (action: () => void): void => {
        key.preventDefault()
        key.stopPropagation()
        action()
      }
      // The turn outline, drawn inside a window, owns every key while it is open.
      if (handleTurnOutlineKey(key)) {
        handled(() => {})
        return
      }
      // A plugin settings overlay opened from the studio takes focus until it closes.
      if (viewDraft) {
        if (pluginOverlay) {
          const handler = pluginOverlayKeyHandlerRef.current
          if (handler) {
            if (handler(key) !== false) handled(() => {})
          } else if (key.name === 'escape') handled(closePluginOverlay)
          return
        }
        handled(() => {
          viewStudioKeyHandlerRef.current?.({ name: key.name, sequence: key.sequence, ctrl: key.ctrl, meta: key.meta, shift: key.shift })
        })
        return
      }
      if (transcriptViewMenuOpen && !key.ctrl && !key.meta && (key.sequence === 'n' || key.sequence === 'c' || key.sequence === 'e')) {
        if (handleViewMenuKey(key.sequence)) {
          handled(() => {})
          return
        }
      }
      if (key.name === 'escape' && later.paneResize.cancel()) {
        handled(() => {})
        return
      }
      const accessoryKey = composerAccessories.controller.handleKey(
        key,
        !pluginOverlay && !composerMention && !composerSlashOpen && !composerHistoryOpen && !composerStashOpen,
      )
      if (accessoryKey === 'input') return
      if (accessoryKey) {
        handled(() => {})
        return
      }
      if (!windowControlsBlocked) {
        const result = engineeringKeyRef.current?.(key)
        if (result === 'input') return
        if (result) {
          handled(() => {})
          return
        }
      }
      if (
        handleWindowControlKeys({
          windowControlsBlocked,
          windowControlMode,
          handled,
          key,
          isCtrl,
          leaveWindowControls,
          sequence,
          readControlWindows,
          pickControlWindow,
          endWindowResizeGroup,
          runWindowControlAction,
          focusedControlKey,
          focusWindowInDirection,
          commandChordPending,
          setCommandChordPending,
          executeCommandPalette,
          setChordHelp,
          showNotice,
          setSplitChordPending,
          cancelPointerGesture,
          isCtrlShift,
          openPopoverKind,
          openPopoverWindow,
          pluginOverlay,
          gitRepoCwd,
          setPluginOverlay,
          openSurfaceWindow,
          focusedWindowSurfaceKind,
          focusedWindowSurface,
          popoverTabs,
          popoverTabToFullScreen,
          returnPopoverWindow,
          spacesMenuOpen,
          spacesKeyRef,
          workspacesEnabled,
          workspaceLaunched,
          setWorkspaceLaunched,
          setWindowPickerOpen,
          setWorkspaceHasSession,
          setFocusedPane,
          setNewSessionCwd,
          workspaceCwd,
          setNewSessionModalOpen,
          splitChordPending,
          composerActive,
          composerTargetSession,
          composerSendState,
          reattachedRunning,
          isKeyRepeat,
          backgroundComposerTasks,
          enterWindowControls,
          openWindowControlMenu,
          toggleWorkspaces,
          openSpaces,
          addSplitPane,
          rotateSplitOrientation,
          cycleWindowLayout,
          resizeFocusedWindow,
          resizeSplitReader,
          shownPopoverTab,
          splitFocusIndex,
          closePopoverTab,
          closeSurfaceWindow,
          closeSplitPane,
          undoWindowLayout,
          redoWindowLayout,
          reopenClosedWindow,
          openRecentWindows,
          jumpToNextWindowAttention,
          setRecentWindowsOnly,
          setWindowSwitcherOpen,
          setWindowBroadcastOpen,
          toggleSplitPanes,
          cycleSplitFocus,
          swapWindowInDirection,
          toggleWindowZoom,
          tabFocusedWindow,
          stepWindowTab,
          focusedWindowItem,
          breakOutWindowTab,
          windowItemKey,
          toggleFloatingFocused,
          resizeSecondaryDivider,
          focusPreviousWindow,
          primaryLeaf,
          focusReaderFromSplit,
          windowNumberOffset,
          windowItems,
          focusSplitPane,
          focusControlWindow,
          cycleSplitPaneSession,
          toggleVoice,
        })
      )
        return
      const cursorIndex = readCursorIndex()
      const selectedTranscriptCard = cursorIndex >= 0 ? visibleTranscriptCards[cursorIndex] : null
      // cardDisplayData is window-relative (preview cap while browsing, sliding
      // window while reading); shift the absolute cursor index into window space.
      const mountedOutput = selectedWindowHandleRef.current?.()?.mountedOutput() ?? { start: 0, cardDisplayData: [], scrollbackExpandedKeys: null }
      const selectedTranscriptCardDisplay =
        cursorIndex >= mountedOutput.start ? (mountedOutput.cardDisplayData[cursorIndex - mountedOutput.start] ?? null) : null
      const selectedAgentToolCards =
        groupedToolView && selectedTranscriptCard && resolvedExpandedKeys.has(selectedTranscriptCard.key) ? agentToolCardsFor(selectedTranscriptCard) : []
      const selectedAgentToolKey = selectedTranscriptCard ? (agentToolCursorByGroupKey[selectedTranscriptCard.key] ?? null) : null
      const selectedAgentToolCard = selectedAgentToolKey ? (selectedAgentToolCards.find((toolCard) => toolCard.key === selectedAgentToolKey) ?? null) : null
      const selectedAgentToolExpanded = selectedAgentToolCard ? agentToolCardIsExpanded(selectedAgentToolCard, expandedCardKeys, collapsedCardKeys) : false
      const reviewKey =
        effectiveFocus === 'messages' &&
        !composerActive &&
        !key.ctrl &&
        !key.meta &&
        !key.option &&
        (['v', 's', 'n', 'm', '{', '}', 'a', 'x', 'A'].includes(sequence) || isShifted('A') || (key.shift && ['j', 'k', 'up', 'down'].includes(key.name)))
      const reviewPane =
        reviewKey && viewSpec.flow === 'stream'
          ? splitFocusIndex === null
            ? selectedWindowHandleRef.current?.()
            : splitPaneHandlesRef.current.get(splitFocusIndex)
          : null
      const reviewDiff = reviewPane && sessionKey(reviewPane.getSession()) === selectedSessionKey ? reviewPane.visibleDiff?.() : null
      const selectedInteractiveTranscriptCard = reviewDiff?.card ?? selectedAgentToolCard ?? selectedTranscriptCard
      const selectedInteractiveTranscriptCardDisplay = reviewDiff
        ? reviewDiff.display
        : selectedAgentToolCard
          ? nestedAgentToolDisplay(
              selectedAgentToolCard,
              selectedAgentToolCard.provider,
              selectedAgentToolExpanded,
              densityState.bodyLines,
              Boolean(syntaxStyle),
              thinkingMode,
            )
          : selectedTranscriptCardDisplay
      if (
        handleModalDialogKeys({
          exitConfirmOpen,
          key,
          handled,
          confirmExit,
          cancelExit,
          worktreeConfirm,
          worktreeModalOpen,
          worktreeKeyHandlerRef,
          remoteCoordinatorTarget,
          remoteCoordinatorKeyHandlerRef,
          teammatesModalOpen,
          teammatesKeyHandlerRef,
          searchMode,
          setSearchMode,
          sessionSearchMode,
          setSessionSearchMode,
          setSessionSearchQuery,
          fileHistoryPath,
          fileHistoryKeyHandlerRef,
          contextMenu,
          contextMenuKeyHandlerRef,
          windowSwitcherOpen,
          windowSwitcherKeyRef,
          windowBroadcastOpen,
          windowBroadcastKeyRef,
          windowPickerOpen,
          windowPickerKeyHandlerRef,
          pluginOverlay,
          pluginOverlayKeyHandlerRef,
          folderPickerForNewSession,
          folderPickerKeyHandlerRef,
        })
      )
        return
      if (
        handleOverlayAndMenuKeys({
          focusedWindowSurface,
          windowSurfaceCaptureRef,
          windowSurfaceKeysRef,
          pendingPermissions,
          focusedWindowSurfaceKind,
          splitChordPending,
          key,
          handled,
          focusReaderFromSplit,
          surfacePanel,
          surfacePanelVisible,
          surfacePanelFocused,
          surfacePluginKeyCaptureRef,
          surfacePluginKeyRef,
          sequence,
          setSurfacePanelExpanded,
          surfacePanelAtBottom,
          setSurfacePanelRows,
          surfacePanelMaxRows,
          setSurfacePanelWidth,
          surfacePanelMaxWidth,
          toggleSurfacePanelPlacement,
          isShifted,
          setSurfacePanelOpen,
          setSurfacePanelFocused,
          surfacePanelKeyHandlerRef,
          pluginManagerOpen,
          pluginManagerKeyHandlerRef,
          newSessionModalOpen,
          newSessionKeyHandlerRef,
          chordHelp,
          setChordHelp,
          runChordHelpRow,
          isCtrl,
          attentionOpen,
          attentionKeyHandlerRef,
          renameSessionKey,
          setRenameSessionKey,
          setRenameDraft,
          commitRename,
          providerMenuOpen,
          closeProviderMenu,
          requestExit,
          modelPickerOpen,
          isModelEffortShortcut,
          setModelPickerOpen,
          modelPicker,
          setTuiCopilotContextTierByKey,
          themeMenuOpen,
          themeMenuKeyHandlerRef,
          transcriptViewMenuOpen,
          closeTranscriptViewMenu,
          toggleLightweightWindows,
          commandPaletteOpen,
          closeCommandPalette,
          commandPalette,
          availablePaletteCommands,
          toggleGuide: keys.commandPaletteMouse.toggleGuide,
          executeCommandPalette,
          transcriptDiffDraft,
          setTranscriptDiffDraft,
          setTranscriptDiffNotes,
          openModelPicker,
        })
      )
        return
      if (
        handleAskAndShortcutKeys({
          pendingPermissions,
          permissionActionLoading,
          questionFocusIndex,
          key,
          questionFreeformEditing,
          handled,
          questionOptionIndex,
          setQuestionFreeformEditing,
          setQuestionFreeformAnswers,
          setQuestionSelections,
          setQuestionOptionIndex,
          setQuestionFocusIndex,
          sequence,
          toggleTuiQuestionOption,
          questionFreeformAnswers,
          submitTuiQuestion,
          respondToTuiPermission,
          permissionOptionIndex,
          setPermissionOptionIndex,
          respondToTuiPlan,
          movePermissionOptionIndex,
          resolvePermissionOptionIndex,
          composerTargetSession,
          selectedSession,
          cycleClaudeComposerPermissionMode,
          executeCommandPalette,
          composerActive,
          isShifted,
          surfacePanelOpen,
          setSurfacePanelOpen,
          setSurfacePanelFocused,
          surfacePanelFocused,
          fullscreenMode,
          composerTextareaRef,
          composerDraft,
          toggleFullscreenMode,
        })
      )
        return
      if (
        handleComposerKeys({
          engageComposer,
          composerActive,
          isCtrl,
          handled,
          pasteSystemClipboardToComposer,
          key,
          composerMention,
          composerMentionResults,
          setComposerMentionDismissedStart,
          setComposerMention,
          setComposerMentionResults,
          composerSlashOpen: composerSlashCell.get().open,
          composerSlashCommands: composerSlashCell.get().commands,
          setComposerSlashDismissed,
          setComposerSlashIndex,
          composerHistoryOpen,
          cancelComposerHistory,
          composerStashOpen,
          setComposerStashOpen,
          setComposerStashIndex,
          composerRewindItems,
          setComposerRewindItems,
          composerSendState,
          reattachedRunning,
          rememberComposerCursor,
          setComposerWindowOpen,
          setComposerActive,
          composerWindowOpen,
          isKeyRepeat,
          interruptPressActive,
          cancelComposerSend,
          setInterruptPressActive,
          interruptPressTimeoutRef,
          toggleComposerWindow,
          activeQueuedComposerSends,
          clearQueuedComposerSends,
          popNewestQueuedComposerSend,
          canUseChannelBridge,
          routeComposerToBridge,
          toggleComposerBridgeRoute,
          searchComposerHistory,
          editComposerInExternalEditor,
          pluginOverlay,
          closePluginOverlay,
          runPluginCommandId,
          composerTargetSession,
          setComposerEnableWorkflow,
          showToggleOutcome,
          commitComposerHistory,
          moveComposerHistory,
          selectComposerHistoryEntry,
          sentHistory,
          toggleComposerHistoryScope,
          sequence,
          setComposerHistoryOpen,
          setComposerHistoryIndex,
          setHistoryIndex,
          composerRewindIndex,
          rewindToPrompt,
          setComposerRewindIndex,
          commitComposerStashEntry,
          selectComposerStashEntry,
          composerStashIndex,
          composerStash,
          composerMentionIndex,
          insertMentionAtCursor,
          setComposerMentionIndex,
          composerSlashIndex,
          insertSlashAtCursor,
          livePromptSuggestion,
          composerTextareaRef,
          setComposerDraft,
          setLivePromptSuggestion,
          composerDraft,
          historyIndex,
        })
      )
        return
      if (!windowControlsBlocked && windowPresentation && key.name === 'escape') {
        handled(restoreWindowPresentation)
        return
      }
      if (
        inspect &&
        isShifted('I') &&
        !key.ctrl &&
        !key.meta &&
        !key.option &&
        !commandChordPending &&
        !splitChordPending &&
        !searchMode &&
        !sessionSearchMode &&
        !composerActive &&
        !windowControlsBlocked &&
        effectiveFocus === 'messages' &&
        !focusedWindowSurface
      ) {
        const card = splitFocusIndex !== null ? splitPaneHandlesRef.current.get(splitFocusIndex)?.getCursorCard() : selectedInteractiveTranscriptCard
        handled(() => {
          if (card && inspectable(card)) inspect({ card, theme })
          else showNotice('info', 'No images or interactive blocks in this message')
        })
        return
      }
      if (
        handleGlobalChordKeys({
          composerActive,
          commandChordPending,
          windowControlsBlocked,
          handled,
          setCommandChordPending,
          key,
          isCtrl,
          showNotice,
          sequence,
          executeCommandPalette,
          setChordHelp,
          setSplitChordPending,
          isShifted,
          toggleFullscreenMode,
          focusedWindowSurface,
          popoverTabFocused,
          focusReaderFromSplit,
          windowSurfaceKeysRef,
          focusedWindowItem,
          composeToSplitPaneSession,
          openComposerWindow,
          toggleTranscriptDetails:
            isScrollbackView && ['activity-log', 'compact-counts', 'command-previews', 'tree-previews'].includes(viewSpec.toolRows)
              ? (splitFocusIndex !== null ? splitPaneHandlesRef.current.get(splitFocusIndex) : selectedWindowHandleRef.current?.())?.toggleScrollbackAll
              : undefined,
          selectedSessionKey,
          selectedInteractiveTranscriptCard,
          reviewKey,
          selectedInteractiveTranscriptCardDisplay,
          splitFocusIndex,
          effectiveFocus,
          splitPaneHandlesRef,
          searchMatches,
          fleetStripVisible,
          fleetPageCount,
          transcriptViewportRows,
          hasPrimaryFrame,
          velocityScrollStep,
          jumpToSearchMatch,
          jumpToMatchingCard,
          jumpToBookmark,
          visibleTabSessions,
          selectStripIndex,
          activeStripIndex,
          tabStripLength,
          setSearchMode,
          jumpToUnreadBoundary,
          jumpToResumeMarker,
          copySelectedMessage,
          openSelectedAsyncQuestionsOrFold,
          replySelectedMessage,
          setThinkingMode,
          showToggleOutcome,
          openFocusedSplitPane,
          tabFromSplitPane,
          closeWindowSessionTab,
          openSplitPaneOverlay,
          openCoordinationBoard,
          splitPaneRunningKeys,
          requestExit,
          setComposerActive,
          pasteSystemClipboardToComposer,
          showRail,
          focusedPane,
          tabFromRail,
          setFocusedPane,
          isCtrlShift,
          runPluginCommand,
          setAttentionOpen,
          jumpToNextAttention,
          fleetStripEnabled,
          setFleetStripEnabled,
          jumpToFleetEntry,
          setFleetPage,
          setWorktreeDraft,
          setWorktreeModalOpen,
          taskPanelOpen,
          setTaskPanelOpen,
          setTaskPanelTab,
          taskPanelTab,
          resizeTaskPanel,
          setTaskPanelExpanded,
          toggleComposerHidden,
          selectedSession,
          setRenameSessionKey,
          setRenameDraft,
          openEditorAt,
        })
      )
        return
      if (
        handleSidebarKeys({
          agentGroupKeys: viewSpec.toolGrouping === 'agents',
          toggleDateGroups: () => {
            // `e` folds the folder the cursor is in; with nothing selected, it folds every group.
            const selectedEntryKey = selectedSession ? `session:${sessionKey(selectedSession)}` : null
            const cursorHeader = sidebarSubagentCursor
              ? sidebarEntries.find((entry) => entry.key === sidebarSubagentCursor && entry.type === 'project')
              : undefined
            const folderKey = cursorHeader?.key ?? (selectedEntryKey ? sidebarFolderBySessionRef.current.get(selectedEntryKey) : undefined)
            const folder = folderKey ? { key: folderKey } : undefined
            if (folder) {
              toggleDateGroup(folder.key)
              return
            }
            setCollapsedDateGroupKeys(() => {
              const headers = sidebarEntries.filter((entry): entry is Extract<SidebarEntry, { type: 'project' }> => entry.type === 'project')
              const foldAll = headers.some((entry) => !entry.collapsed)
              // Each kept key flips its group's default, so folding all keeps a key only where the default is open.
              const next: string[] = []
              for (const entry of headers) {
                if (
                  foldAll !==
                  (entry.defaultCollapsed ??
                    (entry.dateGroup ? isDateBucketCollapsedByDefault(entry.projectName) : isCollapsedByDefaultProject(entry.projectName)))
                )
                  next.push(entry.key)
              }
              return next
            })
          },
          effectiveFocus,
          sidebarSubagentCursor,
          key,
          handled,
          showNotice,
          setSidebarView: railSectionsOn ? cycleRailSection : setSidebarView,
          showToggleOutcome,
          sidebarView,
          moveCoordinatorSelection,
          jumpCoordinatorSelection,
          isShifted,
          openSelectedCoordinatorAgent,
          moveSelection,
          sidebarEntries,
          focusSidebarEntry,
          toggleHideScratch,
          toggleSelectedSessionSettled,
          toggleSidebarSort,
          sidebarSort,
        })
      )
        return
      if (
        handleWindowAndTabKeys({
          effectiveFocus,
          sequence,
          handled,
          jumpToBookmark,
          showRail,
          resizeSidebar,
          key,
          workspaceContext,
          sidebarView,
          selectedSession,
          childrenByParentId,
          setCollapsedSubagentParents,
          sidebarEntries,
          selectedSidebarEntryIndex,
          setSubagentTranscriptSelection,
          setPluginOverlay,
          promotePreviewToTab,
          revealInOtherWorkspace,
          setFocusedPane,
          showTabs,
          selectStripIndex,
          activeStripIndex,
          tabStripLength,
          shownPopoverTab,
          closePopoverTab,
          closeWindowSessionTab,
          sidebarSubagentCursor,
          toggleSidebarGroup: toggleDateGroup,
        })
      )
        return
      if (
        handleReaderKeys({
          effectiveFocus,
          key,
          handled,
          moveAgentToolCursor,
          moveCursor,
          velocityScrollStep,
          jumpToTranscriptIndex,
          isShifted,
          jumpToTranscriptTail,
          transcriptViewportRows,
          isCtrl,
          moveViewport,
          openSelectedAsyncQuestionsOrFold,
          toggleExpansion,
          agentGroupKeys: viewSpec.toolGrouping === 'agents',
          jumpToUnreadBoundary,
          selectedInteractiveTranscriptCard,
          selectedInteractiveTranscriptCardDisplay,
          jumpToResumeMarker,
          toggleBookmarkForCursor,
          replySelectedMessage,
          streamDiff: viewSpec.flow === 'stream',
          diffLayout,
          transcriptDiffHiddenHunkHeaderCardKeys,
          transcriptDiffRowCursorByCardKey,
          setTranscriptDiffSelectionAnchorByCardKey,
          setTranscriptDiffRowCursorForCard,
          committedSessionKey,
          transcriptDiffSelectionAnchorByCardKey,
          transcriptDiffNotes,
          toggleDiff: reader.toggleDiff,
          showNotice,
          openTranscriptDiffNote,
          deleteTranscriptDiffNote,
          sendTranscriptDiffNoteToComposer,
          selectedAgentToolCard: reviewDiff ? null : selectedAgentToolCard,
          selectedAgentToolExpanded,
          resolvedExpandedKeys,
          sequence,
          setSearchMode,
          setSessionSearchMode,
          copySelectedMessage,
          searchMatches,
          jumpToSearchMatch,
          jumpToMatchingCard,
        })
      )
        return
      if (
        handleLetterShortcutKeys({
          sequence,
          composerActive,
          handled,
          setComposerHidden,
          setComposerActive,
          normalizedSearchQuery,
          openNewSessionModal,
          setThinkingMode,
          showToggleOutcome,
          setShowToolCalls,
          setError,
          toggleVelocityScroll,
          commandPalette,
          setCommandPaletteOpen,
          key,
          openProviderMenu,
          openThemeMenu,
          stickyHeaders,
          setStickyHeaders,
          tabsEnabled,
          setTabsEnabled,
          railVisible,
          setRailVisible,
          focusedPane,
          setFocusedPane,
          focusMode,
          setFocusMode,
          density,
          setDensity,
          isShifted,
          transcriptWidth,
          setTranscriptWidth,
          openTranscriptViewMenu,
          refreshSessions,
          provider,
          selectedSessionTarget,
          refreshSelectedSessionDetail,
        })
      )
        return
    }),
  )
  const { readerContextMeta, previewBarText, providerOptions, providerAccent, composerPlaceholder, composerAttachmentLabel } = useStatusLabelGroup({
    loadingSessions,
    followTail,
    pendingNewCountCell,
    selectedSession,
    readerModel,
    rightPaneWidth,
    providerInstances,
    disabledPlugins,
    provider,
    composerTargetSession,
    visibleComposerSending,
    composerExample,
    composerConfig,
    displayAttachments,
    composerDraft,
    composerMentionAttachments,
    composerPromptParts,
  })
  later.composerAttachmentLabel = composerAttachmentLabel
  if (composerDraftShapeRef.current) composerDraftShapeRef.current.attachments = composerAttachmentLabel ?? ''
  const composerDockStatsForGroup = useComposerDockStatsForGroup({
    embeddedComposer,
    composerFill: viewSpec.composerFill,
    stripSeparator: viewSpec.stripSeparator,
    stripOrder: viewSpec.stripOrder,
    stripHints: viewSpec.stripHints,
    briefHints: viewSpec.briefHints,
    buildComposerStatsSegments,
    composerVisualLineCount,
    composerDraft,
    composerKnobSegmentsCell,
    theme,
    composerLocationSegmentsCell,
    composerWindowVisualLineCount,
    composerAttachmentLabel,
    composerActive,
    composerFocusBlocked,
    fullscreenMode,
    composerAccentColor,
    routeComposerToBridge,
    routeComposerToIde,
    visibleComposerSending,
    reattachedRunning,
    composerDockTextareaWidth,
    composerWindowWidth,
    interruptPressActiveCell,
    composerConfig,
    composerTargetSession,
    visibleRunningToolCountCell,
    canUseChannelBridge,
    canUseIdeBridge,
    composerKeysTargetTurn,
    composerIdleFooterHint,
    statusBarInDock,
    commandChordPendingCell,
    splitChordPendingCell,
    attentionNeedsInputCount,
    footerSegmentsCell,
    rightPaneWidth,
    composerSlashHint,
    composerWindowContentWidth,
    composerRewindItemsCell,
    composerRewindIndex,
    setComposerRewindItems,
    rewindToPrompt,
    composerSlashCell,
    composerSlashIndex,
    insertSlashAtCursor,
  })
  const {
    composerStripCell,
    composerDockStatsFor,
    composerBaseTextareaStyle,
    composerDockTextareaStyle,
    chatComposerFocused,
    composerChatTextareaStyle,
    composerDockSendingHintSegments,
    chatComposerStatusWidth,
    chatComposerStatsWidth,
    chatComposerHintFitted,
    chatComposerHintWidth,
    pickSlashInsteadOfSubmit,
  } = composerDockStatsForGroup
  // Codex /side: send the aside once the fork is the ready composer target.
  useEffect(() => {
    const pending = pendingForkSendRef.current
    if (!pending || composerTargetSessionIdentity !== pending.key || composerPreparingTargetKey) return
    pendingForkSendRef.current = null
    void sendComposerMessage(pending.text)
  }, [composerPreparingTargetKey, composerTargetSessionIdentity, sendComposerMessage])
  const submitComposerFromDockGroup = useSubmitComposerFromDockGroup({
    pickSlashInsteadOfSubmit,
    sendComposerMessage,
    composerTextareaRef,
    composerDraft,
    composerTargetSession,
    rememberComposerCursor,
    setComposerWindowOpen,
    composerActive,
    windowControlMode,
    composerPlaceholder,
    composerSyntaxStyle,
    theme,
    composerIcon: composerPromptIcon,
    handleComposerContentChange,
    composerChatTextareaStyle,
    composerBaseTextareaStyle,
    composerDockTextareaStyle,
    composerMentionCell,
    composerMentionResultsCell,
    composerMentionIndex,
    composerAccentColor,
    composerConfig,
    composerProvider,
    composerSlashCell,
    composerSlashIndex,
    composerHistoryOpenCell,
    sentHistoryCell,
    composerHistoryScopeLabelCell,
    composerHistoryIndex,
    composerRewindItemsCell,
    composerRewindIndex,
    composerStashOpenCell,
    composerStashCell,
    composerStashIndex,
    activeQueuedComposerSends,
    composerQueueDurableCell,
    composerWindowOpen,
    composerHidden,
    presentationHidesComposer,
    embeddedComposer,
    composerDockHeight,
    chatComposerFocused,
    stripStatRowCell,
    composerStripCell,
    runWidgetCommand: runPluginCommandId,
    setComposerActive,
    composerDockTextareaHeight,
    chatComposerStatusWidth,
    chatComposerStatsWidth,
    composerSlashHint,
    clickComposerStatus,
    composerDockStatsFor,
    composerDraftState,
    hoverComposerStatus,
    setComposerStatusHover,
    composerStatusHoverCell,
    chatComposerHintWidth,
    visibleComposerSending,
    composerDockSendingHintSegments,
    chatComposerHintFitted,
    presentationFocusMode,
    isStreamView,
    viewIdleTicker: viewSpec.idleTicker,
    contextUsageCell,
    selectedSession,
    contextUsageStatusCell,
    followTail,
    isScrollbackView,
    pendingNewCountCell,
    viewAppTabs,
    fleetStripVisible,
    errorCell,
    showToolCalls,
    toolCallsPinnedBy: viewSpec.showToolCalls === false ? (activeCustomView?.name ?? TRANSCRIPT_VIEW_LABELS[transcriptView] ?? transcriptView) : null,
    normalizedSearchQueryCell,
    providerAccent,
    showTabs,
    transcriptView,
    readerTitle,
    readerContextMeta,
    fleetStripSegmentsCell,
    setShowToolCalls,
    setError,
    searchQueryCell,
    searchMatchesCell,
    searchMatchIndexCell,
    visibleTranscriptCards,
    turnRunningForComposer,
    chatTurnStatusRows,
    densityState,
    composerSendStartedAt,
    composerWaitingStatusSeedCell,
    composerWaitingSuffixCell,
    workingAnimation: viewSpec.workingAnimation,
    composerWaitingOnUser,
    visibleAwaitingPersistedTurn,
    selectedSessionKey,
  })
  const { readerHeaderChrome, readerFooterChrome } = submitComposerFromDockGroup
  // A window drawing the selected transcript as a pane takes it from here.
  useTranscriptWindowChromeHost(readerHeaderChrome, readerFooterChrome)

  return {
    ...openMoveWorkspaceMenuGroup,
    ...controlWindowIndexGroup,
    ...composerDockStatsForGroup,
    ...submitComposerFromDockGroup,
    recentWindowsOnlyCell,
    setRecentWindowsOnly,
    focusPreviousWindow,
    openRecentWindows,
    pickOverviewNode,
    shelfOverviewWindow,
    shelfOverviewWindows,
    restoreOverviewWindows,
    applyOverviewWindowAction,
    previewBarText,
    providerOptions,
    composerAttachmentLabel,
  } as const
}
