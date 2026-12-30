/** @jsxImportSource @opentui/react */
// The layout of the whole workspace.
import { tuiFocus } from '../../shell/focusService'
import { type TuiTranscriptCard } from '../../../format'
import { type ThreadedMessage } from '../../../../lib/threading'
import { tuiSchedules } from '../../shell/schedulesService'
import { tuiBeads } from '../../shell/beadsService'
import { tuiProjects } from '../../shell/projectsService'
import { TuiPopupIconSetContext, TuiIconSetContext } from '../../iconContext'
import { BordersContext, FocusStripeContext } from '../borders'
import { PaneResizeProvider } from '../../paneResize'
import { LiveTurnProvider } from '../../liveTurn'
import { PluginWidgetHost, TopBarWidgetHost } from '../../shell/PluginWidgetHost'
import { TOP_CENTER_WIDGET_Z_INDEX, MODAL_CONTENT_Z_INDEX, MODAL_SCRIM_Z_INDEX, paintModalScrim } from '../../layers'
import { EngineeringFrame } from '../../engineering/EngineeringFrame'
import { sessionKey, sidebarEntrySession } from '../sessionList'
import { agentToolCardsFor } from '../transcriptRows'
import { writeClipboard } from '../clipboard'
import { PluginSurfaceHost } from '../../shell/PluginSurfaceHost'
import { Drawn, markRootRender } from '../../cell'
import { SpacesManager, WorkspaceTabs } from '../../SpacesNavigation'
import { NEW_SPACE_ID, newWorkspaceIn } from '../../../../lib/spaces/list'
import { StripItemsFeed } from '../overlays/StripItemsFeed'
import { ModAppPublisher } from '../overlays/ModAppPublisher'
import { FloatingWindowLayer } from '../overlays/FloatingWindowLayer'
import { FLOATING_PANE_INDEX } from '../layoutConstants'
import { WindowButton } from '../../WindowButton'
import { FULLSCREEN_EXIT_LABEL } from '../PromptNavigation'
import { WorkspaceBody } from '../overlays/WorkspaceBody'
import { SessionRail } from '../overlays/SessionRail'
import { SidebarFilters } from '../SidebarFilters'
import { ExplorerOpenSessions } from '../ExplorerRail'
import { formatSessionTitle } from '../../../format'
import { RailSectionHeading, RailActivityBar, availableRailSections } from '../RailSections'
import { tuiIcon, tuiGlyph } from '../../icons'
import { SidebarStatus } from '../SidebarChrome'
import { CoordinatorFilters } from '../../CoordinatorSidebar'
import { TaskSidePanelFrame } from '../overlays/TaskSidePanelFrame'
import { ProviderMenuOverlay } from '../overlays/ProviderMenuOverlay'
import { ModelPickerOverlay } from '../overlays/ModelPickerOverlay'
import { TranscriptViewMenuOverlay, viewMenuItemKey } from '../overlays/TranscriptViewMenuOverlay'
import { TranscriptSearchBar } from '../overlays/TranscriptSearchBar'
import { SessionSearchBar } from '../overlays/SessionSearchBar'
import { QuestionPickerOverlay } from '../overlays/QuestionPickerOverlay'
import { ComposerAccessoryHost } from '../../shell/ComposerAccessoryHost'
import { ComposerStatusStack } from '../overlays/ComposerStatusStack'
import { TerminalTargetStrip } from '../overlays/TerminalTargetStrip'
import { ComposerDock } from '../overlays/ComposerDock'
import { SpanText } from '../../SpanText'
import { inlineSegmentPressProps, renderInlineTextSegments } from '../inlineText'
import { TeammatesAttention } from '../../TeammatesAttention'
import { RGBA } from '@opentui/core'
import { NewSessionModal } from '../../NewSessionModal'
import { PluginOverlayHost } from '../overlays/PluginOverlayHost'
import { AttentionInboxPopover } from '../../AttentionInboxPopover'
import { rectsAround } from '../backdropHole'
import { ComposerWindow } from '../overlays/ComposerWindow'
import { GridSecondDivider } from '../overlays/GridSecondDivider'
import { WindowGroupDividers } from '../overlays/WindowGroupDividers'
import { ResizeReadout } from '../../ResizeReadout'
import { SessionDragOverlay } from '../overlays/SessionDragOverlay'
import { SplitDividerLabel } from '../overlays/SplitDividerLabel'
import { WindowControlOverlay } from '../../WindowControlOverlay'
import { ContextMenu, WindowBroadcastPopover, WindowLayoutPicker, PluginManagerPopover, RemoteCoordinatorPopover } from '../lazyOverlays'
import { WorkspaceOverview } from '../../WorkspaceOverview'
import { describeSavedLayout } from '../../windowLayoutStore'
import { SurfacePanelResizeLayer } from '../overlays/SurfacePanelResizeLayer'
import { CommandPaletteOverlay } from '../overlays/CommandPaletteOverlay'
import { ChordHelpOverlay } from '../overlays/ChordHelpOverlay'
import { closeInteractiveCoordinator } from '../../interactiveCoordinatorStore'
import { ExitConfirmOverlay } from '../overlays/ExitConfirmOverlay'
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
import { SubagentRoster } from '../SubagentRoster'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginHost } from './pluginCommands'
import type { ShellOverview } from './overview'
import type { PluginServices } from './services'
import type { WindowMoves } from './arrangement'
import type { WindowFocus } from './focus'
import type { KeyRouting } from './keys'
import type { WindowOverview } from './windowOverview'
import type { WindowRendering } from './rendering'

const NO_PANEL_CARDS: TuiTranscriptCard[] = []
const NO_PANEL_MESSAGES: ThreadedMessage[] = []
/** What a plugin's strip item may read, shared with the Omni bar's items. */
const STRIP_ITEM_SERVICES = { beads: tuiBeads, schedules: tuiSchedules, 'focus-mode': tuiFocus, projects: tuiProjects } as const

// Asked for only when a new space is being made: it opens the search index.
const knownProjectFolders = async () => (await import('../../../../lib/spaces/projects')).knownProjects()

export function useWorkspaceLayout({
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
  overview,
  services,
  arrangement,
  focus,
  keys,
  windowOverview,
  rendering,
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
  overview: ShellOverview
  services: PluginServices
  arrangement: WindowMoves
  focus: WindowFocus
  keys: KeyRouting
  windowOverview: WindowOverview
  rendering: WindowRendering
}) {
  const { selectedSessionKey } = props
  const {
    scopedRepositoryOverlayCell,
    workspaceContext,
    workspaceId,
    workspaceCwd,
    workspacesEnabled,
    workspaceLaunched,
    setWorkspaceLaunched,
    setWorkspaceHasSession,
    spacesMenuOpenCell,
    setSpacesMenuOpen,
    spacesMenuSelectionCell,
    spacesCloseIdCell,
    spacesQuickSwitchCell,
    spacesKeyRef,
    openSpaces,
    allProjects,
    setAllProjects,
    includeWorktrees,
    setIncludeWorktrees,
    sidebarTag,
    setSidebarTag,
    liftAcrossSpaces,
    setLiftAcrossSpaces,
    renderer,
    terminalWidth,
    terminalHeight,
    topBarWidgets,
    provider,
    themeMode,
    showBorders,
    density,
    viewDraft,
    viewSpec,
    globalLightweightWindows,
    embeddedComposer,
    focusMode,
    windowPresentation,
    fullscreenMode,
    tabsEnabled,
    setTabOrientation,
    splitReaderShare,
    splitArrangement,
    treeDividerDragCell,
    setTreeDividerDrag,
    treeDividerCheckpointedRef,
    treeDividerActivePathRef,
    watchedCoordinator,
    windowPickerOpen,
    setWindowPickerOpen,
    windowSwitcherOpenCell,
    setWindowSwitcherOpen,
    windowBroadcastOpenCell,
    setWindowBroadcastOpen,
    windowSurfacePeek,
    windowSwitcherKeyRef,
    windowBroadcastKeyRef,
    windowLayoutRestoreRequestRef,
    windowLayoutPreviewCell,
    setWindowLayoutPreview,
    savedWindowLayoutsCell,
    popoverTabs,
    shownPopoverTab,
    setTopBarHeight,
    topBarLimit,
    topBarRows,
    workspaceSwitcherVisible,
    setTopCenterRows,
    reserveTopCenter,
    shellHeight,
    workspaceBodyRef,
    bodyOrigin,
    engineeringLayout,
    sidebarActivity,
    setSidebarActivity,
    width,
    height,
    engineeringKeyRef,
    floatingWindow,
    floatGesturingCell,
    windowControlMode,
    contextMenuCell,
    setContextMenu,
    contextMenuKeyHandlerRef,
    windowAreaRef,
    windowOverflowRef,
    sessionDragCell,
    sessionPressingCell,
    splitDividerDraggingCell,
    setSplitDividerDragging,
    splitSecondaryShare,
    hoveredWindowBorderCell,
    setHoveredWindowBorder,
    secondaryDividerHoveredCell,
    setSecondaryDividerHovered,
    splitDividerPointCell,
    splitPaneActions,
    sessionDragHandlers,
    chordHelpCell,
    splitFocusIndex,
    splitPaneShouldYield,
  } = shell
  const {
    sidebarSort,
    sidebarView,
    setSidebarView,
    surfacePanelFocused,
    setSurfacePanelFocused,
    surfacePanelResizingCell,
    setSurfacePanelResizing,
    surfacePanelResizeFromRef,
    sessions,
    runningSessionsCell,
    liveSubagentsCell,
    showToolCalls,
    tabDisplay,
    TAB_BAR_HEIGHT,
    sidebarTags,
    setSelectedSessionKey,
    sessionDetail,
  } = selection
  const {
    loadingSessions,
    loadingDetailCell,
    setError,
    toasts,
    setFocusedPane,
    providerMenuOpenCell,
    providerMenuIndex,
    themeMenuOpen,
    transcriptViewMenuOpenCell,
    transcriptViewMenuIndexCell,
    setTranscriptViewMenuIndex,
    commandPaletteOpenCell,
    commandPalette,
    exitConfirmOpenCell,
    exitCleanupInProgressCell,
    editorInitialPathCell,
    editorInitialLineCell,
    newSessionModalOpen,
    setNewSessionModalOpen,
    newSessionProviderCell,
    newSessionCwdCell,
    setNewSessionCwd,
    newSessionBusyCell,
    folderPickerForNewSession,
    newSessionKeyHandlerRef,
    pluginOverlay,
    pluginOpenRequestsCell,
    pluginManagerOpenCell,
    setPluginManagerOpen,
    pluginManagerKeyHandlerRef,
    attentionOpen,
    setAttentionOpen,
    attentionKeyHandlerRef,
    attentionRespondingIdCell,
    worktreeModalOpen,
    setWorktreeModalOpen,
    setWorktreeDraft,
    worktreeConfirm,
    setWorktreeConfirm,
    setCoordBoardRunId,
    checkpointFocusPromptCell,
    fileHistoryPath,
    taskPanelTabCell,
    composerSessions,
    composerOwnerKey,
    searchMode,
    setSearchMode,
    searchQueryCell,
    setSearchQuery,
    searchMatchIndexCell,
    sessionSearchMode,
    setSessionSearchMode,
    sessionSearchQueryCell,
    setSessionSearchQuery,
    readTranscriptCursorKey,
    composerActive,
    setComposerActive,
    composerWindowOpen,
    composerHidden,
    composerDraftState,
    composerDraft,
    composerLiveTodosCell,
    composerStashOpenCell,
    composerHistoryOpenCell,
    composerSendState,
    composerSendStartedAt,
    pendingPermissions,
    permissionActionLoadingCell,
    permissionOptionIndexCell,
    resolvePermissionOptionIndex,
    reattachedRunning,
    questionFocusIndexCell,
    questionOptionIndexCell,
    questionSelectionsCell,
    questionFreeformAnswersCell,
    questionFreeformEditingCell,
    hasLiveReasoning,
    liveTranscriptStore,
    livePromptSuggestionCell,
    liveStatusCell,
    tuiEffortCell,
    tuiPermissionModeByKeyCell,
    tuiCodexApprovalByKeyCell,
    tuiCopilotPermissionModeByKeyCell,
    modelPickerOpenCell,
    modelPicker,
    openTabSessions,
    sidebarScrollRef,
    tabSelectRef,
    composerAccessories,
    accessorySummary,
    composerTextareaRef,
    themeMenuKeyHandlerRef,
    worktreeKeyHandlerRef,
    teammatesModalOpen,
    remoteCoordinatorTargetCell,
    setRemoteCoordinatorTarget,
    remoteCoordinatorKeyHandlerRef,
  } = interaction
  const { theme, densityState, presentationFocusMode, showRail, effectiveFocus, railIconSet, railTheme, selectedSession, hasPrimaryFrame } = lifecycle
  const { composerTargetSession, attentionItemsCell, recentlyWrittenKeysCell, composerProvider, composerCopilotContextTierCell, composerAccentColor } =
    attention
  const {
    codexThinking,
    readPanelMessages,
    liveAssistantTextCardVisible,
    transcriptCards,
    visibleTranscriptCards,
    selectedWindowHandleRef,
    jumpToTranscriptIndex,
  } = transcript
  const {
    railSectionsOn,
    railSection,
    railFixed,
    selectRailSection,
    toggleSidebarSort,
    searchMatchesCell,
    gitRepoCwd,
    gitSessionId,
    handoffBriefSyntaxStyle,
    filteredSessionsForSidebarCell,
    sidebarFilterNoteCell,
    sidebarEntriesCell,
  } = rail
  const {
    presentationHidesComposer,
    composerDockHeight,
    composerDockTextareaHeight,
    composerAccessoryRows,
    rosterRows,
    rosterFallback,
    composerWorkingDirectory,
    composerIconSet,
    pluginStripItemsCell,
    stripStatRowCell,
    composerWaitingSuffixCell,
    composerWaitingStatusSeedCell,
    composerSlashHint,
    appendDiffCommentPromptToComposer,
    composerActivityVisible,
    visibleComposerSending,
    composerTurnStatusInBorder,
    visibleAwaitingPersistedTurn,
    visibleLiveText,
    visibleComposerErrorCell,
    visibleRunningToolCountCell,
    toolsRowActivitiesCell,
    composerWaitingOnUser,
    questionPickerPlan,
    statusBarInDock,
    surfacePanelOnRight,
    surfacePanelAtBottom,
    effectiveSurfacePanelRows,
    mainContentHeight,
    taskPanelVisible,
    effectiveTaskPanelWidth,
    effectiveSurfacePanelWidth,
    rightPanelsWidth,
    sidebarWidth,
    verticalTabsWidth,
    readerAreaWidth,
    orderedWindowKeys,
    windowZoom,
  } = composer
  const {
    popoverHostSlot,
    windowNumberOffset,
    treeGeometry,
    windowOverflowRows,
    windowAreaHeight,
    fittedWindows,
    arrangedLayout,
    arrangedVisible,
    openTabByKey,
    windowItems,
    floatingItem,
    windowItemKey,
    focusedWindowSurfaceKind,
    windowTargets,
    overflowWindowItems,
    badgeForWindow,
    rightPaneWidth,
    readerRowBudget,
    composerAreaOffset,
    composerAreaWidth,
    composerDockTextareaWidth,
    composerWindowWidth,
    composerWindowHeight,
    composerWindowLeft,
    composerWindowTop,
    composerWindowContentWidth,
    composerWindowTextareaWidth,
  } = geometry
  const {
    composerWindowHeaderHeight,
    composerWindowFooterHeight,
    composerWindowEditorHeight,
    visibleTabSessions,
    showTabs,
    showHorizontalTabs,
    pinnedRowCount,
    showPreviewBar,
    runningTabKeys,
    tabWidth,
    tabOptions,
    activeStripIndex,
    surfacePanelHeight,
    sidebarExtraRows,
    sidebarRowBudget,
    sidebarInnerWidth,
    sidebarProviderBadgeText,
    sidebarHeaderPrefixWidth,
    sidebarHeaderBaseTextCell,
    sidebarProviderAccent,
    sidebarCountLabelCell,
    coordinatorSidebarHeader,
    openProviderMenu,
    closeProviderMenu,
    closeThemeMenu,
  } = reader
  const {
    viewMenuItems,
    editedBuiltinViews,
    viewMenuOriginRef,
    chooseTranscriptView,
    previewViewMenuItem,
    viewStudioKeyHandlerRef,
    discardViewDraft,
    chooseViewMenuItem,
    applyModelPickerOption,
    applyModelPickerEffort,
    applyModelPickerPermission,
    availablePaletteCommands,
  } = views
  const { chooseProvider, closeSessionTab, selectTabSession, switchToTab, respondToAttentionItem, openAttentionSession, dismissAttentionItem } = sessionActions
  const {
    composerStatusHoverCell,
    setComposerStatusHover,
    hoverComposerStatus,
    clickComposerStatus,
    composerBackdropHoleCell,
    newSessionScratchCell,
    setNewSessionScratch,
    openNewSessionModal,
    cycleNewSessionProvider,
    openNewSessionFolderPicker,
    spacesPickedFolderCell,
    setSpacesPickedFolder,
    browseFolderForSpace,
    closeFolderPickerFor,
    submitNewSession,
    openCoordinationAgentSession,
  } = creation
  const {
    tabManagerPluginOn,
    railExplorer,
    railBadgesCell,
    explorerBadgesCell,
    explorerOpenCollapsedCell,
    setExplorerOpenCollapsed,
    sidebarRowElementsCell,
    sidebarScrollbarOptions,
  } = sidebarRows
  const { composerTerminalTargetsCell, openComposerTargetMenu } = sending
  const { footerSegmentsCell, composerStatusMessageCell, composerTargetMessage, showNotice } = position
  const { showToggleOutcome, restoreWindowPresentation, voiceStatusCell } = presentation
  const { openTabManagerFromStrip, saveCurrentWindowLayout, editSavedWindowLayout, restoreWindowLayout, deleteSavedWindowLayout } = layouts
  const { openSurfaceWindow, showPopoverTab, closePopoverTab, openPopoverTabMenu, selectStripIndex } = surfaces
  const {
    accessoryTurn,
    composerAccessoryServices,
    runPluginCommandId,
    runComposerWindowWidgetCommand,
    runCommandForPlugin,
    modAppActions,
    modSessionsCell,
    modAppSnapshot,
  } = pluginCommands
  const { hasWorktreeTask, popupIconSet } = overview
  const {
    pluginServices,
    topBarServices,
    pluginServicesFor,
    pluginSessionFor,
    pluginLiveTranscript,
    folderPickerServices,
    registerFolderPickerKeys,
    closePluginOverlay,
    closeFileHistory,
    registerFileHistoryKeys,
    fileHistoryServices,
    openEditorAt,
    registerTeammatesKeys,
    offerTeammatesPlacement,
    registerPluginOverlayKeys,
    pluginSelectedDetail,
    offerPopoverPlacement,
    currentWindowLayoutAction,
  } = services
  const {
    setWindowPickerKeyHandler,
    applyWindowLayout,
    windowKeyTitle,
    dockFloatingWindow,
    startFloatGesture,
    floatDockHintCell,
    moveFloatGesture,
    endFloatGesture,
    rectOf,
    bodyRect,
    bodyRectOf,
    bodyWindowAreaRect,
    readNestedDragPreview,
    readProjectedWindowGeometry,
    dragSplitDivider,
    endSplitDividerDrag,
  } = arrangement
  const { focusReaderFromSplit, toggleWindowZoom, pickWindowTarget, sendBroadcastPrompt } = focus
  const { chordHelpMouse, runPaletteCommand, commandPaletteMouse } = keys
  const {
    recentWindowsOnlyCell,
    pickOverviewNode,
    shelfOverviewWindow,
    shelfOverviewWindows,
    restoreOverviewWindows,
    applyOverviewWindowAction,
    openMoveWorkspaceMenu,
    dragTreeDivider,
    controlMenuTargetCell,
    windowControlsBlocked,
    readControlWindows,
    pickControlWindow,
    openWindowControlMenu,
    previewBarText,
    providerOptions,
    composerStripCell,
    composerWindowMetaSegmentsCell,
    composerWindowDraftFor,
    composerDockBackground,
    composerDockTitleWidth,
    composerDockRouted,
    composerDockEmphasized,
    composerDockBorderTitle,
    composerWindowBorderTitle,
    composerDockFooterHint,
    composerDockSendingHintSegments,
    dockFooterCell,
    dockFooterStatsFor,
    composerWindowFooterHint,
    composerWindowSendingHintSegments,
    composerWindowFooterHintWidth,
    composerWindowFooterStatsWidth,
    submitComposerFromDock,
    submitComposerFromWindow,
    renderComposerTextarea,
    renderComposerMentionPanel,
    renderComposerSlashPanel,
    renderComposerHistoryPanel,
    renderComposerRewindPanel,
    renderComposerStashPanel,
    renderComposerQueuePanel,
  } = windowOverview
  const {
    readerFrameNode,
    zooming,
    zoomedIndex,
    windowHiddenByZoom,
    zoomAware,
    renderWindowItem,
    keptScope,
    windowBusy,
    transcriptBytes,
    isTab,
    holdTranscript,
    renderSurfaceLayer,
    renderSplitPane,
    resizeSurfacePanelBy,
    tabCloseHit,
    popoverTabAt,
    tabAt,
    surfacePanelElement,
    paneResize,
    modalScrimOpen,
    fullScreenPopoverOpen,
  } = rendering

  // Building the elements is part of the render: a cell read here would be drawn once and go stale.
  const workspace = (
    <TuiPopupIconSetContext.Provider value={popupIconSet}>
      <TuiIconSetContext.Provider value={viewSpec.windowIconSet ?? viewSpec.iconSet}>
        <FocusStripeContext.Provider value={viewSpec.focusStripe}>
          <BordersContext.Provider value={showBorders ? 'drawn' : viewSpec.insetPanels ? 'inset' : 'flush'}>
            <PaneResizeProvider value={paneResize.context}>
              <LiveTurnProvider transcript={liveTranscriptStore} sessions={composerSessions} ownerKey={composerOwnerKey}>
                <box width={terminalWidth} height={terminalHeight} flexDirection="column" backgroundColor={theme.bg}>
                  {/* The scrim lives in the workspace body and dims everything painted before it, but z-index only
        ranks siblings: at its own index this island painted after the body and stayed bright behind a modal.
        Below the body it is painted first, so it is dimmed (or covered by the Omni bar row) while one is up. */}
                  <PluginWidgetHost
                    slot="top-center"
                    theme={theme}
                    width={terminalWidth}
                    height={terminalHeight}
                    zIndex={modalScrimOpen ? -1 : TOP_CENTER_WIDGET_Z_INDEX}
                    runCommand={runPaletteCommand}
                    reserveRows={reserveTopCenter}
                    onRowsChange={setTopCenterRows}
                  />
                  {topBarRows ? (
                    <TopBarWidgetHost
                      widgets={topBarWidgets}
                      theme={theme}
                      width={terminalWidth}
                      height={topBarLimit}
                      services={topBarServices}
                      onRowsChange={setTopBarHeight}
                    />
                  ) : null}
                  <EngineeringFrame
                    inspectorWindowOpen={engineeringLayout.preferences.inspectorPlacement === 'window'}
                    inspectorWindowExpanded={splitFocusIndex !== null && windowZoom === splitFocusIndex}
                    onInspectorLeave={focusReaderFromSplit}
                    inspectorWindowFocused={focusedWindowSurfaceKind === 'engineering-inspector' && !composerActive}
                    onInspectorWindow={() => openSurfaceWindow('engineering-inspector')}
                    onInspectorExpandWindow={() => toggleWindowZoom(splitFocusIndex)}
                    onActivateEngineering={() => chooseTranscriptView('engineering')}
                    layout={engineeringLayout}
                    terminalWidth={terminalWidth}
                    terminalHeight={shellHeight}
                    theme={theme}
                    cwd={gitRepoCwd || workspaceCwd || process.cwd()}
                    workspaceId={workspaceId}
                    coordination={watchedCoordinator}
                    onOpenCoordinator={(runId) => {
                      if (runId) setCoordBoardRunId(runId)
                      runPluginCommandId('coord-board')
                    }}
                    onOpenCoordinatorAgent={openCoordinationAgentSession}
                    sessions={sessions}
                    sessionsLoading={loadingSessions}
                    transcriptLoadingCell={loadingDetailCell}
                    getSelectedMessageKey={() => selectedWindowHandleRef.current?.()?.getCursorCard()?.key ?? readTranscriptCursorKey()}
                    composerContext={accessorySummary ?? undefined}
                    onOpenSession={(key) => {
                      const target = sessions.find((session) => sessionKey(session) === key) ?? openTabByKey.get(key)
                      if (!target) {
                        showNotice('info', 'Session is not in the loaded catalog')
                        return false
                      }
                      selectTabSession(target)
                      return true
                    }}
                    session={selectedSession}
                    cards={engineeringLayout.active ? transcriptCards : NO_PANEL_CARDS}
                    messages={engineeringLayout.active ? readPanelMessages() : NO_PANEL_MESSAGES}
                    attention={attentionItemsCell}
                    running={runningSessionsCell}
                    recent={recentlyWrittenKeysCell}
                    blocked={windowControlsBlocked}
                    registerKeys={(handler) => {
                      engineeringKeyRef.current = handler
                    }}
                    onFocus={() => {
                      setComposerActive(false)
                      setSurfacePanelFocused(false)
                      setFocusedPane('messages')
                    }}
                    onJump={(key) => {
                      const index = visibleTranscriptCards.findIndex((card) => card.key === key || agentToolCardsFor(card).some((tool) => tool.key === key))
                      if (index >= 0) jumpToTranscriptIndex(index)
                      else showNotice('info', 'Source is outside the loaded transcript')
                    }}
                    onAttention={(item) => {
                      openAttentionSession(item)
                      setAttentionOpen(true)
                    }}
                    onAcknowledge={dismissAttentionItem}
                    onDiagnostics={() => runPluginCommandId('diagnostics')}
                    onReview={() => runPluginCommandId('git')}
                    onOpenFile={(path, line) => openEditorAt(path, line)}
                    onAppend={(text) => {
                      appendDiffCommentPromptToComposer(text)
                      setComposerActive(true)
                    }}
                    onCopy={(text) => {
                      void writeClipboard(text, renderer).then(
                        () => showNotice('info', 'Handoff Markdown copied'),
                        (error) => showNotice('error', String(error)),
                      )
                    }}
                    renderTerminal={(panelWidth, panelHeight, focused, register, capture) => (
                      <PluginSurfaceHost
                        surfaceId="terminal"
                        placement="panel"
                        cwd={gitRepoCwd || workspaceCwd}
                        provided={pluginServices}
                        theme={theme}
                        width={panelWidth}
                        height={panelHeight}
                        focused={focused}
                        onClose={() => engineeringLayout.setPreferences((previous) => ({ ...previous, drawerOpen: false }))}
                        onCaptureChange={capture}
                        onKeyHandlerReady={(handler) =>
                          register((key) => {
                            handler(key)
                            return true
                          })
                        }
                      />
                    )}
                  >
                    <box ref={workspaceBodyRef} width={width} height={height} flexDirection="column" backgroundColor={theme.bg}>
                      <Drawn from={[spacesMenuOpenCell]}>
                        {() => {
                          const spacesMenuOpen = spacesMenuOpenCell.get()
                          return spacesMenuOpen ? (
                            <Drawn from={[spacesMenuSelectionCell, spacesCloseIdCell, spacesQuickSwitchCell, spacesPickedFolderCell]}>
                              {() => {
                                const spacesMenuSelection = spacesMenuSelectionCell.get(),
                                  spacesCloseId = spacesCloseIdCell.get(),
                                  spacesQuickSwitch = spacesQuickSwitchCell.get(),
                                  spacesPickedFolder = spacesPickedFolderCell.get()
                                return (
                                  <SpacesManager
                                    controller={workspaceContext.controller}
                                    theme={theme}
                                    width={width}
                                    height={height}
                                    initialId={spacesMenuSelection}
                                    closeId={spacesCloseId}
                                    quickSwitch={spacesQuickSwitch}
                                    onClose={() => {
                                      setSpacesMenuOpen(false)
                                      setSpacesPickedFolder(undefined)
                                    }}
                                    onKeyHandlerReady={(handler) => {
                                      spacesKeyRef.current = handler
                                    }}
                                    loadProjects={knownProjectFolders}
                                    initialFolder={spacesPickedFolder}
                                    onBrowseFolder={browseFolderForSpace}
                                  />
                                )
                              }}
                            </Drawn>
                          ) : null
                        }}
                      </Drawn>
                      {workspaceSwitcherVisible ? (
                        <WorkspaceTabs
                          theme={theme}
                          width={width}
                          onManage={openSpaces}
                          under={fullScreenPopoverOpen}
                          style={viewSpec.workspaceTabStyle ?? viewSpec.tabStyle}
                          iconSet={viewSpec.workspaceIconSet ?? viewSpec.iconSet}
                        />
                      ) : null}
                      <StripItemsFeed
                        cwd={composerWorkingDirectory ?? ''}
                        sessionKey={selectedSessionKey}
                        services={STRIP_ITEM_SERVICES}
                        active={viewSpec.stripPlugins}
                        into={pluginStripItemsCell}
                      />
                      <ModAppPublisher snapshot={modAppSnapshot} sessions={modSessionsCell} actions={modAppActions} />
                      <FloatingWindowLayer
                        origin={bodyOrigin}
                        presentationActive={Boolean(windowPresentation)}
                        maximized={windowZoom === FLOATING_PANE_INDEX}
                        floatingItem={floatingItem}
                        floatingWindow={floatingWindow}
                        fullscreenMode={fullscreenMode}
                        windowSurfacePeek={windowSurfacePeek}
                        readerAreaWidth={readerAreaWidth}
                        windowAreaHeight={windowAreaHeight}
                        windowAreaRef={windowAreaRef}
                        sidebarWidth={sidebarWidth}
                        verticalTabsWidth={verticalTabsWidth}
                        tabsEnabled={tabsEnabled}
                        theme={theme}
                        rectOf={rectOf}
                        startFloatGesture={startFloatGesture}
                        moveFloatGesture={moveFloatGesture}
                        endFloatGesture={endFloatGesture}
                        renderSplitPane={renderSplitPane}
                        dockFloatingWindow={dockFloatingWindow}
                      />
                      {windowPresentation ? (
                        <box
                          id="presentation-restore"
                          position="absolute"
                          top={(windowAreaRef.current?.y ?? bodyOrigin.y) - bodyOrigin.y}
                          right={rightPanelsWidth}
                          height={1}
                          zIndex={60}
                          backgroundColor={theme.surface2}
                          onMouseDown={(event) => {
                            if (event.button === 0) {
                              event.stopPropagation()
                              restoreWindowPresentation()
                            }
                          }}
                        >
                          {fullscreenMode ? (
                            <WindowButton
                              id="presentation-restore-button"
                              label={FULLSCREEN_EXIT_LABEL}
                              theme={theme}
                              foreground={theme.cyan}
                              background={theme.surface2}
                              onPress={restoreWindowPresentation}
                            />
                          ) : (
                            <text fg={theme.cyan} selectable={false} wrapMode="none">
                              {' ZOOM · Ctrl+B m restore '}
                            </text>
                          )}
                        </box>
                      ) : null}
                      <WorkspaceBody
                        isolatedView={engineeringLayout.active}
                        rail={
                          <Drawn
                            from={[
                              sessionSearchQueryCell,
                              explorerBadgesCell,
                              railBadgesCell,
                              sidebarCountLabelCell,
                              sidebarFilterNoteCell,
                              sidebarHeaderBaseTextCell,
                              sidebarEntriesCell,
                              sidebarRowElementsCell,
                            ]}
                          >
                            {() => {
                              const sessionSearchQuery = sessionSearchQueryCell.get(),
                                explorerBadges = explorerBadgesCell.get(),
                                railBadges = railBadgesCell.get(),
                                sidebarCountLabel = sidebarCountLabelCell.get(),
                                sidebarFilterNote = sidebarFilterNoteCell.get(),
                                sidebarHeaderBaseText = sidebarHeaderBaseTextCell.get(),
                                sidebarEntries = sidebarEntriesCell.get(),
                                sidebarRowElements = sidebarRowElementsCell.get()
                              return (
                                <SessionRail
                                  iconSet={railIconSet}
                                  onViewChange={(view) => {
                                    setSidebarView(view)
                                    setComposerActive(false)
                                    setFocusedPane('sessions')
                                  }}
                                  onFocus={() => {
                                    setComposerActive(false)
                                    setFocusedPane('sessions')
                                  }}
                                  controls={
                                    railFixed || (railSectionsOn && railSection === 'spaces') ? undefined : (
                                      <SidebarFilters
                                        hideSearch={railSectionsOn && railSection !== 'search'}
                                        onOpenMenu={setContextMenu}
                                        idPrefix="sidebar"
                                        theme={railTheme}
                                        query={sessionSearchQuery}
                                        searchFocused={sessionSearchMode}
                                        iconSet={railIconSet}
                                        onSearchFocus={() => {
                                          setComposerActive(false)
                                          setFocusedPane('sessions')
                                          setSessionSearchMode(true)
                                        }}
                                        onQuery={setSessionSearchQuery}
                                        onSubmit={() => {
                                          const sidebarEntries = sidebarEntriesCell.get()
                                          const first = sidebarEntries.map(sidebarEntrySession).find(Boolean)
                                          if (first) setSelectedSessionKey(sessionKey(first))
                                          setSessionSearchMode(false)
                                        }}
                                        scope={allProjects ? 'all' : 'repo'}
                                        activity={sidebarActivity}
                                        onScope={(scope) => setAllProjects(scope === 'all')}
                                        onActivity={setSidebarActivity}
                                        tags={sidebarTags}
                                        tag={sidebarTag}
                                        onTag={setSidebarTag}
                                        includeWorktrees={includeWorktrees}
                                        onIncludeWorktrees={setIncludeWorktrees}
                                        liftAcrossSpaces={liftAcrossSpaces}
                                        onLiftAcrossSpaces={workspacesEnabled ? setLiftAcrossSpaces : undefined}
                                      />
                                    )
                                  }
                                  openSessions={
                                    railExplorer && !railSectionsOn ? (
                                      <Drawn from={[explorerOpenCollapsedCell]}>
                                        {() => {
                                          const explorerOpenCollapsed = explorerOpenCollapsedCell.get()
                                          return (
                                            <ExplorerOpenSessions
                                              sessions={openTabSessions}
                                              selectedKey={selectedSessionKey}
                                              titleOf={formatSessionTitle}
                                              collapsed={explorerOpenCollapsed}
                                              onToggle={() => setExplorerOpenCollapsed((value) => !value)}
                                              width={sidebarInnerWidth}
                                              theme={railTheme}
                                              iconSet={railIconSet}
                                              badges={explorerBadges}
                                              onSelect={(session) => {
                                                selectTabSession(session)
                                                setFocusedPane('messages')
                                              }}
                                              onClose={closeSessionTab}
                                            />
                                          )
                                        }}
                                      </Drawn>
                                    ) : null
                                  }
                                  explorer={railExplorer}
                                  actions={viewSpec.activitySidebar && !railExplorer && !railSectionsOn ? viewSpec.sidebarFooter : 'hidden'}
                                  sections={
                                    railSectionsOn
                                      ? {
                                          current: railSection,
                                          barEdge: viewSpec.railSections === 'top' ? 'top' : 'bottom',
                                          heading: (
                                            <RailSectionHeading
                                              section={railSection}
                                              width={sidebarWidth}
                                              theme={railTheme}
                                              newIcon={tuiIcon(railIconSet, 'new-session', '+')}
                                              onNewSession={openNewSessionModal}
                                            />
                                          ),
                                          bar: (
                                            <RailActivityBar
                                              section={railSection}
                                              sections={availableRailSections(workspacesEnabled)}
                                              onSelect={selectRailSection}
                                              width={sidebarWidth - 2}
                                              theme={railTheme}
                                              iconSet={railIconSet}
                                              edge={viewSpec.railSections === 'top' ? 'top' : 'bottom'}
                                              badges={railBadges}
                                            />
                                          ),
                                        }
                                      : undefined
                                  }
                                  status={
                                    <SidebarStatus
                                      theme={railTheme}
                                      iconSet={railIconSet}
                                      count={sidebarCountLabel}
                                      note={railFixed ? '' : sidebarFilterNote}
                                      onClearNote={() => {
                                        setSidebarTag(null)
                                        setSidebarActivity(null)
                                      }}
                                    />
                                  }
                                  coordinatorControls={
                                    <CoordinatorFilters
                                      theme={railTheme}
                                      iconSet={railIconSet}
                                      searchFocused={sessionSearchMode}
                                      onOpenMenu={setContextMenu}
                                      onSearchFocus={() => {
                                        setComposerActive(false)
                                        setFocusedPane('sessions')
                                        setSessionSearchMode(true)
                                      }}
                                      onSubmit={() => setSessionSearchMode(false)}
                                    />
                                  }
                                  onNewSession={openNewSessionModal}
                                  onProviderPress={openProviderMenu}
                                  showRail={showRail}
                                  sidebarWidth={sidebarWidth}
                                  sidebarExtraRows={sidebarExtraRows}
                                  mainContentHeight={mainContentHeight}
                                  sidebarView={sidebarView}
                                  effectiveFocus={effectiveFocus}
                                  theme={railTheme}
                                  coordinatorSidebarHeader={coordinatorSidebarHeader}
                                  sidebarHeaderBaseText={sidebarHeaderBaseText}
                                  toggleSidebarSort={toggleSidebarSort}
                                  showToggleOutcome={showToggleOutcome}
                                  sidebarSort={sidebarSort}
                                  sidebarHeaderPrefixWidth={sidebarHeaderPrefixWidth}
                                  sidebarProviderBadgeText={sidebarProviderBadgeText}
                                  sidebarProviderAccent={sidebarProviderAccent}
                                  workspacesEnabled={workspacesEnabled}
                                  openSpaces={openSpaces}
                                  fullScreenPopoverOpen={fullScreenPopoverOpen}
                                  setAllProjects={setAllProjects}
                                  allProjects={allProjects}
                                  sidebarInnerWidth={sidebarInnerWidth}
                                  sidebarRowBudget={sidebarRowBudget}
                                  density={density}
                                  sidebarScrollbarOptions={sidebarScrollbarOptions}
                                  loadingSessions={loadingSessions}
                                  sessions={sessions}
                                  sidebarEntries={sidebarEntries}
                                  sidebarScrollRef={sidebarScrollRef}
                                  sidebarRowElements={sidebarRowElements}
                                  previewEnabled={effectiveFocus === 'sessions' && !windowControlsBlocked}
                                />
                              )
                            }}
                          </Drawn>
                        }
                        onNewSession={openNewSessionModal}
                        onOpenTabManager={tabManagerPluginOn ? openTabManagerFromStrip : undefined}
                        surfacePanelAtBottom={surfacePanelAtBottom}
                        mainContentHeight={mainContentHeight}
                        theme={theme}
                        workspacesEnabled={workspacesEnabled}
                        fullScreenPopoverOpen={fullScreenPopoverOpen}
                        sessions={sessions}
                        showTabs={showTabs}
                        verticalTabsWidth={verticalTabsWidth}
                        tabOptions={tabOptions}
                        activeStripIndex={activeStripIndex}
                        runningTabKeys={runningTabKeys}
                        visibleTabSessions={visibleTabSessions}
                        closeSessionTab={closeSessionTab}
                        popoverTabs={popoverTabs}
                        closePopoverTab={closePopoverTab}
                        setTabOrientation={setTabOrientation}
                        setError={setError}
                        splitPaneActions={splitPaneActions}
                        openPopoverTabMenu={openPopoverTabMenu}
                        sessionDragHandlers={sessionDragHandlers}
                        selectStripIndex={selectStripIndex}
                        readerAreaWidth={readerAreaWidth}
                        showHorizontalTabs={showHorizontalTabs}
                        pinnedRowCount={pinnedRowCount}
                        TAB_BAR_HEIGHT={TAB_BAR_HEIGHT}
                        tabSelectRef={tabSelectRef}
                        tabWidth={tabWidth}
                        popoverTabAt={popoverTabAt}
                        tabCloseHit={tabCloseHit}
                        showPopoverTab={showPopoverTab}
                        tabAt={tabAt}
                        selectTabSession={switchToTab}
                        showPreviewBar={showPreviewBar}
                        selectedSession={selectedSession}
                        previewBarText={previewBarText}
                        windowOverflowRows={windowOverflowRows}
                        windowOverflowRef={windowOverflowRef}
                        overflowWindowItems={overflowWindowItems}
                        badgeForWindow={badgeForWindow}
                        pickWindowTarget={pickWindowTarget}
                        showNotice={showNotice}
                        windowAreaRef={windowAreaRef}
                        workspaceLaunched={workspaceLaunched}
                        workspaceCwd={workspaceCwd}
                        setWorkspaceLaunched={setWorkspaceLaunched}
                        setWorkspaceHasSession={setWorkspaceHasSession}
                        setFocusedPane={setFocusedPane}
                        setNewSessionCwd={setNewSessionCwd}
                        setNewSessionModalOpen={setNewSessionModalOpen}
                        openSurfaceWindow={openSurfaceWindow}
                        setWindowPickerOpen={setWindowPickerOpen}
                        windowSurfacePeek={windowSurfacePeek}
                        readerFrameNode={readerFrameNode}
                        hasPrimaryFrame={hasPrimaryFrame}
                        orderedWindowKeys={orderedWindowKeys}
                        treeGeometry={treeGeometry}
                        windowItems={windowItems}
                        windowHiddenByZoom={windowHiddenByZoom}
                        popoverHostSlot={popoverHostSlot}
                        windowItemKey={windowItemKey}
                        zoomedIndex={zoomedIndex}
                        windowAreaHeight={windowAreaHeight}
                        keptScope={keptScope}
                        windowBusy={windowBusy}
                        transcriptBytes={transcriptBytes}
                        isTab={isTab}
                        holdTranscript={holdTranscript}
                        renderWindowItem={renderWindowItem}
                        zoomAware={zoomAware}
                        windowZoom={windowZoom}
                        zooming={zooming}
                        renderSurfaceLayer={renderSurfaceLayer}
                        selectedWindowHandleRef={selectedWindowHandleRef}
                        selectedSessionKey={selectedSessionKey}
                        windowControlsBlocked={windowControlsBlocked}
                        shownPopoverTab={shownPopoverTab}
                        taskPanelVisible={taskPanelVisible}
                        effectiveTaskPanelWidth={effectiveTaskPanelWidth}
                        effectiveSurfacePanelWidth={effectiveSurfacePanelWidth}
                        surfacePanelHeight={surfacePanelHeight}
                        surfacePanelOnRight={surfacePanelOnRight}
                        surfacePanelElement={surfacePanelElement}
                        width={width}
                        height={height}
                        showBorders={showBorders}
                        tabDisplay={tabDisplay}
                        taskPanel={
                          <Drawn from={[composerLiveTodosCell, taskPanelTabCell]}>
                            {() => {
                              const composerLiveTodos = composerLiveTodosCell.get(),
                                taskPanelTab = taskPanelTabCell.get()
                              return (
                                <TaskSidePanelFrame
                                  taskPanelVisible={taskPanelVisible}
                                  effectiveSurfacePanelWidth={effectiveSurfacePanelWidth}
                                  effectiveTaskPanelWidth={effectiveTaskPanelWidth}
                                  surfacePanelHeight={surfacePanelHeight}
                                  taskPanelMessages={taskPanelVisible ? readPanelMessages() : NO_PANEL_MESSAGES}
                                  composerLiveTodos={composerLiveTodos}
                                  selectedSession={selectedSession}
                                  theme={theme}
                                  visibleTranscriptCards={taskPanelVisible ? visibleTranscriptCards : NO_PANEL_CARDS}
                                  jumpToTranscriptIndex={jumpToTranscriptIndex}
                                  taskPanelTab={taskPanelTab}
                                />
                              )
                            }}
                          </Drawn>
                        }
                        menus={
                          <>
                            <Drawn from={[providerMenuOpenCell]}>
                              {() => {
                                const providerMenuOpen = providerMenuOpenCell.get()
                                return providerMenuOpen ? (
                                  <ProviderMenuOverlay
                                    themeMode={themeMode}
                                    theme={theme}
                                    close={closeProviderMenu}
                                    presentationFocusMode={presentationFocusMode}
                                    options={providerOptions}
                                    selected={providerMenuIndex}
                                    choose={chooseProvider}
                                    width={width}
                                  />
                                ) : null
                              }}
                            </Drawn>
                            <Drawn from={[modelPickerOpenCell]}>
                              {() => {
                                const modelPickerOpen = modelPickerOpenCell.get()
                                return modelPickerOpen ? (
                                  <Drawn
                                    from={[
                                      composerCopilotContextTierCell,
                                      tuiEffortCell,
                                      tuiPermissionModeByKeyCell,
                                      tuiCodexApprovalByKeyCell,
                                      tuiCopilotPermissionModeByKeyCell,
                                    ]}
                                  >
                                    {() => {
                                      const composerCopilotContextTier = composerCopilotContextTierCell.get(),
                                        tuiEffort = tuiEffortCell.get(),
                                        tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get(),
                                        tuiCodexApprovalByKey = tuiCodexApprovalByKeyCell.get(),
                                        tuiCopilotPermissionModeByKey = tuiCopilotPermissionModeByKeyCell.get()
                                      return (
                                        <ModelPickerOverlay
                                          picker={modelPicker}
                                          themeMode={themeMode}
                                          theme={theme}
                                          width={width}
                                          height={height}
                                          accent={composerAccentColor}
                                          contextTier={composerCopilotContextTier}
                                          effort={tuiEffort}
                                          permissionModes={{
                                            claude: tuiPermissionModeByKey,
                                            codex: tuiCodexApprovalByKey,
                                            copilot: tuiCopilotPermissionModeByKey,
                                          }}
                                          applyModel={applyModelPickerOption}
                                          applyEffort={applyModelPickerEffort}
                                          applyPermission={applyModelPickerPermission}
                                        />
                                      )
                                    }}
                                  </Drawn>
                                ) : null
                              }}
                            </Drawn>
                            <Drawn from={[transcriptViewMenuOpenCell, transcriptViewMenuIndexCell]}>
                              {() => {
                                const transcriptViewMenuOpen = transcriptViewMenuOpenCell.get(),
                                  transcriptViewMenuIndex = transcriptViewMenuIndexCell.get()
                                return (
                                  <TranscriptViewMenuOverlay
                                    transcriptViewMenuOpen={transcriptViewMenuOpen}
                                    width={width}
                                    height={height}
                                    viewMenuItems={viewMenuItems}
                                    editedBuiltinViews={editedBuiltinViews}
                                    viewMenuOriginKey={
                                      viewMenuOriginRef.current ? viewMenuItemKey(viewMenuOriginRef.current.view, viewMenuOriginRef.current.customId) : null
                                    }
                                    focusMode={focusMode}
                                    theme={theme}
                                    transcriptViewMenuIndex={transcriptViewMenuIndex}
                                    setTranscriptViewMenuIndex={setTranscriptViewMenuIndex}
                                    previewViewMenuItem={previewViewMenuItem}
                                    chooseViewMenuItem={chooseViewMenuItem}
                                    lightweightWindows={globalLightweightWindows}
                                  />
                                )
                              }}
                            </Drawn>
                          </>
                        }
                      />
                      {viewDraft ? (
                        // The View Studio plugin is the editing panel; the root keeps the draft (the transcript draws with it) and the stored views.
                        <PluginSurfaceHost
                          surfaceId="view-studio"
                          placement="overlay"
                          scrim={false}
                          provided={pluginServices}
                          runCommand={runCommandForPlugin}
                          theme={theme}
                          width={width}
                          height={height}
                          focused
                          onClose={discardViewDraft}
                          onKeyHandlerReady={(handler) => {
                            viewStudioKeyHandlerRef.current = handler
                          }}
                        />
                      ) : null}

                      {/* Under the reader the panel takes these rows in flow. The main row above
          keeps to its height (it would otherwise grow into them, and the
          reader's frame with it), and the panel must be laid out here rather
          than positioned out of the main row: a renderable outside its parent's
          bounds is painted but takes no mouse events. */}
                      {surfacePanelAtBottom ? (
                        <box
                          id="surface-panel-frame"
                          height={effectiveSurfacePanelRows}
                          width={readerAreaWidth}
                          marginLeft={sidebarWidth + verticalTabsWidth}
                          flexShrink={0}
                          overflow="hidden"
                        >
                          {surfacePanelElement}
                        </box>
                      ) : null}

                      <Drawn from={[searchMatchIndexCell]}>
                        {() => {
                          const searchMatchIndex = searchMatchIndexCell.get()
                          return (
                            <Drawn from={[searchMatchesCell, searchQueryCell]}>
                              {() => {
                                const searchMatches = searchMatchesCell.get(),
                                  searchQuery = searchQueryCell.get()
                                return (
                                  <TranscriptSearchBar
                                    searchMode={searchMode}
                                    width={width}
                                    theme={theme}
                                    searchMatches={searchMatches}
                                    searchMatchIndex={searchMatchIndex}
                                    searchQuery={searchQuery}
                                    setSearchQuery={setSearchQuery}
                                    jumpToTranscriptIndex={jumpToTranscriptIndex}
                                    setSearchMode={setSearchMode}
                                  />
                                )
                              }}
                            </Drawn>
                          )
                        }}
                      </Drawn>

                      <Drawn from={[filteredSessionsForSidebarCell, sessionSearchQueryCell, sidebarEntriesCell]}>
                        {() => {
                          const filteredSessionsForSidebar = filteredSessionsForSidebarCell.get(),
                            sessionSearchQuery = sessionSearchQueryCell.get(),
                            sidebarEntries = sidebarEntriesCell.get()
                          return (
                            <SessionSearchBar
                              sessionSearchMode={sessionSearchMode && !(showRail && sidebarView === 'sessions')}
                              width={width}
                              theme={theme}
                              filteredSessionsForSidebar={filteredSessionsForSidebar}
                              sessions={sessions}
                              sessionSearchQuery={sessionSearchQuery}
                              setSessionSearchQuery={setSessionSearchQuery}
                              sidebarEntries={sidebarEntries}
                              setSelectedSessionKey={setSelectedSessionKey}
                              setSessionSearchMode={setSessionSearchMode}
                            />
                          )
                        }}
                      </Drawn>

                      <Drawn
                        from={[
                          questionFocusIndexCell,
                          questionSelectionsCell,
                          questionOptionIndexCell,
                          questionFreeformAnswersCell,
                          questionFreeformEditingCell,
                          permissionActionLoadingCell,
                          permissionOptionIndexCell,
                        ]}
                      >
                        {() => {
                          const questionFocusIndex = questionFocusIndexCell.get(),
                            questionSelections = questionSelectionsCell.get(),
                            questionOptionIndex = questionOptionIndexCell.get(),
                            questionFreeformAnswers = questionFreeformAnswersCell.get(),
                            questionFreeformEditing = questionFreeformEditingCell.get(),
                            permissionActionLoading = permissionActionLoadingCell.get(),
                            permissionOptionIndex = permissionOptionIndexCell.get()
                          return (
                            <QuestionPickerOverlay
                              pendingPermissions={pendingPermissions}
                              width={width}
                              questionPickerPlan={questionPickerPlan()}
                              questionFocusIndex={questionFocusIndex}
                              theme={theme}
                              questionSelections={questionSelections}
                              questionOptionIndex={questionOptionIndex}
                              questionFreeformAnswers={questionFreeformAnswers}
                              questionFreeformEditing={questionFreeformEditing}
                              permissionActionLoading={permissionActionLoading}
                              permissionOptionIndex={permissionOptionIndex}
                              resolvePermissionOptionIndex={resolvePermissionOptionIndex}
                            />
                          )
                        }}
                      </Drawn>

                      <ComposerAccessoryHost
                        key={composerOwnerKey}
                        turn={accessoryTurn}
                        session={composerTargetSession ?? selectedSession}
                        draft={composerDraft}
                        disabled={composerSendState === 'sending'}
                        visible={!composerWindowOpen && !composerHidden && !presentationHidesComposer}
                        controller={composerAccessories.controller}
                        isCurrent={composerAccessories.isCurrent}
                        services={composerAccessoryServices}
                        theme={theme}
                        width={composerAreaWidth}
                        viewportWidth={width}
                        height={height}
                        marginLeft={composerAreaOffset}
                      />

                      {/* Kept to the composer's column, or it paints over a rail running down beside it. */}
                      <box marginLeft={composerAreaOffset} width={composerAreaWidth} flexShrink={0} flexDirection="column">
                        <Drawn from={[liveStatusCell, livePromptSuggestionCell]}>
                          {() => {
                            const liveStatus = liveStatusCell.get(),
                              livePromptSuggestion = livePromptSuggestionCell.get()
                            return (
                              <Drawn from={[toolsRowActivitiesCell, visibleRunningToolCountCell, composerStatusMessageCell, visibleComposerErrorCell]}>
                                {() => {
                                  const toolsRowActivities = toolsRowActivitiesCell.get(),
                                    visibleRunningToolCount = visibleRunningToolCountCell.get(),
                                    composerStatusMessage = composerStatusMessageCell.get(),
                                    visibleComposerError = visibleComposerErrorCell.get()
                                  return (
                                    <Drawn from={[tuiEffortCell, composerWaitingStatusSeedCell]}>
                                      {() => {
                                        const tuiEffort = tuiEffortCell.get(),
                                          composerWaitingStatusSeed = composerWaitingStatusSeedCell.get()
                                        return (
                                          <ComposerStatusStack
                                            presentationHidesComposer={presentationHidesComposer}
                                            usageBanner={viewSpec.usageBanner}
                                            messages={viewSpec.usageBanner ? sessionDetail?.rawMessages : undefined}
                                            liveStatus={liveStatus}
                                            visibleComposerSending={visibleComposerSending}
                                            theme={theme}
                                            width={composerAreaWidth}
                                            hasLiveReasoning={hasLiveReasoning}
                                            hideLiveReasoning={!viewSpec.liveReasoning}
                                            composerProvider={composerProvider}
                                            tuiEffort={tuiEffort}
                                            codexThinking={codexThinking}
                                            embeddedComposer={embeddedComposer}
                                            composerTurnStatusInBorder={composerTurnStatusInBorder}
                                            dotStatus={viewSpec.composerStatus === 'dot'}
                                            statusMarker={
                                              viewSpec.composerStatusMarker === 'auto' ? undefined : tuiGlyph(composerIconSet, viewSpec.composerStatusMarker)
                                            }
                                            hideLiveText={!viewSpec.liveText}
                                            densityState={densityState}
                                            composerSendStartedAt={composerSendStartedAt}
                                            composerWaitingStatusSeed={composerWaitingStatusSeed}
                                            composerWaitingSuffixCell={composerWaitingSuffixCell}
                                            workingAnimation={viewSpec.workingAnimation}
                                            composerWaitingOnUser={composerWaitingOnUser}
                                            reattachedRunning={reattachedRunning}
                                            visibleAwaitingPersistedTurn={visibleAwaitingPersistedTurn}
                                            composerTargetSession={composerTargetSession}
                                            externalWriter={sessionDetail?.externalWriter}
                                            visibleLiveToolActivities={toolsRowActivities}
                                            runningToolsOnly={viewSpec.toolsRow === 'running'}
                                            toolsCount={viewSpec.toolsRow === 'count'}
                                            toolsLabel={viewSpec.toolsLabel}
                                            toolsMarks={viewSpec.toolsMarks}
                                            toolsSeparator={viewSpec.toolsSeparator}
                                            visibleRunningToolCount={visibleRunningToolCount}
                                            composerActivityVisible={composerActivityVisible}
                                            livePromptSuggestion={livePromptSuggestion}
                                            composerSendState={composerSendState}
                                            composerStatusMessage={composerStatusMessage}
                                            visibleLiveText={visibleLiveText}
                                            visibleComposerError={visibleComposerError}
                                            liveAssistantTextCardVisible={liveAssistantTextCardVisible}
                                            composerAccentColor={composerAccentColor}
                                          />
                                        )
                                      }}
                                    </Drawn>
                                  )
                                }}
                              </Drawn>
                            )
                          }}
                        </Drawn>
                      </box>

                      <box marginLeft={composerAreaOffset} width={composerAreaWidth} flexShrink={0} flexDirection="column">
                        {!composerWindowOpen && !composerHidden && !presentationHidesComposer
                          ? renderComposerMentionPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20))
                          : null}
                        <Drawn from={[composerHistoryOpenCell, composerStashOpenCell]}>
                          {() => {
                            const composerHistoryOpen = composerHistoryOpenCell.get(),
                              composerStashOpen = composerStashOpenCell.get()
                            return !composerWindowOpen && !composerHidden && !presentationHidesComposer && !composerHistoryOpen && !composerStashOpen
                              ? renderComposerSlashPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20))
                              : null
                          }}
                        </Drawn>
                        {!composerWindowOpen && !composerHidden && !presentationHidesComposer
                          ? renderComposerHistoryPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20))
                          : null}
                        {!composerWindowOpen && !composerHidden && !presentationHidesComposer
                          ? renderComposerStashPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20))
                          : null}
                        {!composerWindowOpen && !composerHidden && !presentationHidesComposer
                          ? renderComposerRewindPanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20))
                          : null}
                        <Drawn from={[composerHistoryOpenCell, composerStashOpenCell]}>
                          {() => {
                            const composerHistoryOpen = composerHistoryOpenCell.get(),
                              composerStashOpen = composerStashOpenCell.get()
                            return !composerWindowOpen && !composerHidden && !presentationHidesComposer && !composerHistoryOpen && !composerStashOpen
                              ? renderComposerQueuePanel(composerAreaWidth, Math.max(composerAreaWidth - 4, 20))
                              : null
                          }}
                        </Drawn>
                      </box>

                      <Drawn from={[composerTerminalTargetsCell]}>
                        {() => {
                          const composerTerminalTargets = composerTerminalTargetsCell.get()
                          return composerTerminalTargets.length > 0 && !composerWindowOpen && !composerHidden && !presentationHidesComposer ? (
                            <TerminalTargetStrip
                              targets={composerTerminalTargets}
                              theme={theme}
                              left={composerAreaOffset}
                              width={composerAreaWidth}
                              bottom={composerDockHeight + composerAccessoryRows}
                            />
                          ) : null
                        }}
                      </Drawn>
                      <Drawn from={[voiceStatusCell, composerStatusHoverCell]}>
                        {() => {
                          const voiceStatus = voiceStatusCell.get(),
                            composerStatusHover = composerStatusHoverCell.get()
                          return (
                            <Drawn from={[composerTerminalTargetsCell, composerWaitingStatusSeedCell]}>
                              {() => {
                                const composerTerminalTargets = composerTerminalTargetsCell.get(),
                                  composerWaitingStatusSeed = composerWaitingStatusSeedCell.get()
                                return (
                                  <ComposerDock
                                    cyanPrompt={viewSpec.markerColor === 'cyan'}
                                    terminalComposer={viewSpec.terminalComposer}
                                    stripClock={viewSpec.stripClock}
                                    stripSeparator={viewSpec.stripSeparator}
                                    runWidgetCommand={runPluginCommandId}
                                    composerWindowOpen={composerWindowOpen}
                                    composerHidden={composerHidden}
                                    presentationHidesComposer={presentationHidesComposer}
                                    embeddedComposer={embeddedComposer}
                                    composerAreaOffset={composerAreaOffset}
                                    composerAreaWidth={composerAreaWidth}
                                    composerDockBackground={composerDockBackground}
                                    fullscreenMode={fullscreenMode}
                                    composerDockRouted={composerDockRouted}
                                    hideDockTitle={!viewSpec.composerTitle || viewSpec.compactComposer}
                                    stripStatRowCell={stripStatRowCell}
                                    composerStripCell={composerStripCell}
                                    dockBorderStyle={
                                      viewSpec.composerBorder === 'square' || viewSpec.composerBorder === 'rules' ? 'single' : viewSpec.composerBorder
                                    }
                                    dockBorderRules={viewSpec.composerBorder === 'rules'}
                                    stripLayout={viewSpec.stripLayout}
                                    composerDockEmphasized={composerDockEmphasized}
                                    composerAccentColor={composerAccentColor}
                                    theme={theme}
                                    composerTurnStatusInBorder={composerTurnStatusInBorder}
                                    onComposerTargetClick={openComposerTargetMenu}
                                    composerTargetMessage={
                                      composerTerminalTargets.length > 0
                                        ? `To: ${composerTerminalTargets.length === 1 ? `terminal ${composerTerminalTargets[0]!.name}` : `${composerTerminalTargets.length} terminals · ${composerTerminalTargets.map((target) => target.name).join(', ')}`}`
                                        : !viewSpec.currentTarget &&
                                            !composerDockRouted &&
                                            composerTargetSession &&
                                            sessionKey(composerTargetSession) === selectedSessionKey
                                          ? null
                                          : composerTargetMessage
                                    }
                                    composerDockTitleWidth={composerDockTitleWidth}
                                    composerDockBorderTitle={composerDockBorderTitle}
                                    composerDockHeight={composerDockHeight}
                                    surfacePanelFocused={surfacePanelFocused}
                                    setSurfacePanelFocused={setSurfacePanelFocused}
                                    composerActive={composerActive}
                                    setComposerActive={setComposerActive}
                                    composerTextareaRef={composerTextareaRef}
                                    composerDockTextareaWidth={composerDockTextareaWidth}
                                    composerSendStartedAt={composerSendStartedAt}
                                    composerWaitingStatusSeed={composerWaitingStatusSeed}
                                    composerWaitingSuffixCell={composerWaitingSuffixCell}
                                    workingAnimation={viewSpec.workingAnimation}
                                    composerWaitingOnUser={composerWaitingOnUser}
                                    renderComposerTextarea={renderComposerTextarea}
                                    submitComposerFromDock={submitComposerFromDock}
                                    composerDockTextareaHeight={composerDockTextareaHeight}
                                    voiceStatus={voiceStatus}
                                    composerSlashHint={composerSlashHint}
                                    clickComposerStatus={clickComposerStatus}
                                    dockFooterStatsFor={dockFooterStatsFor}
                                    composerDraftState={composerDraftState}
                                    hoverComposerStatus={hoverComposerStatus}
                                    setComposerStatusHover={setComposerStatusHover}
                                    composerStatusHover={composerStatusHover}
                                    dockFooterCell={dockFooterCell}
                                    selectedSession={selectedSession}
                                    visibleComposerSending={visibleComposerSending}
                                    composerDockSendingHintSegments={composerDockSendingHintSegments}
                                    composerDockFooterHint={composerDockFooterHint}
                                  />
                                )
                              }}
                            </Drawn>
                          )
                        }}
                      </Drawn>

                      {rosterRows > 0 && composerTargetSession ? (
                        <SubagentRoster
                          cell={liveSubagentsCell}
                          session={composerTargetSession}
                          fallback={rosterFallback}
                          rows={rosterRows}
                          background={composerDockBackground}
                          marginLeft={composerAreaOffset}
                          width={composerAreaWidth}
                          height={height}
                          theme={theme}
                          glyphs={viewSpec.subagentGlyphs}
                          iconSet={composerIconSet}
                        />
                      ) : null}

                      <ComposerAccessoryHost
                        key={`footer:${composerOwnerKey}`}
                        placement="footer"
                        turn={accessoryTurn}
                        session={composerTargetSession ?? selectedSession}
                        draft={composerDraft}
                        disabled={composerSendState === 'sending'}
                        visible={!composerWindowOpen && !composerHidden && !presentationHidesComposer}
                        controller={composerAccessories.controller}
                        isCurrent={composerAccessories.isCurrent}
                        services={composerAccessoryServices}
                        theme={theme}
                        width={composerAreaWidth}
                        viewportWidth={width}
                        height={height}
                        marginLeft={composerAreaOffset}
                      />

                      <Drawn from={[footerSegmentsCell]}>
                        {() => {
                          const footerSegments = footerSegmentsCell.get()
                          return !searchMode && !fullscreenMode && !statusBarInDock ? (
                            <box
                              backgroundColor={theme.surface2}
                              marginLeft={composerAreaOffset}
                              width={composerAreaWidth}
                              paddingX={1}
                              height={1}
                              flexShrink={0}
                              flexDirection="row"
                              overflow="hidden"
                            >
                              <box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
                                <SpanText wrapMode="none" {...inlineSegmentPressProps(footerSegments, Math.max(composerAreaWidth - 2, 20))}>
                                  {renderInlineTextSegments(footerSegments, Math.max(composerAreaWidth - 2, 20), theme.dim)}
                                </SpanText>
                              </box>
                              <TeammatesAttention inline theme={theme} width={Math.floor(composerAreaWidth / 3)} session={selectedSession} />
                            </box>
                          ) : null
                        }}
                      </Drawn>

                      <TuiIconSetContext.Provider value={popupIconSet}>
                        {folderPickerForNewSession ? (
                          <Drawn from={[newSessionCwdCell]}>
                            {() => {
                              const newSessionCwd = newSessionCwdCell.get()
                              return (
                                <PluginSurfaceHost
                                  surfaceId="files"
                                  placement="overlay"
                                  cwd={newSessionCwd || gitRepoCwd}
                                  provided={folderPickerServices}
                                  theme={theme}
                                  syntaxStyle={handoffBriefSyntaxStyle}
                                  width={width}
                                  height={height}
                                  focused
                                  onClose={closeFolderPickerFor}
                                  onKeyHandlerReady={registerFolderPickerKeys}
                                />
                              )
                            }}
                          </Drawn>
                        ) : null}

                        {newSessionModalOpen && !folderPickerForNewSession ? (
                          <box
                            position="absolute"
                            top={0}
                            left={0}
                            width={width}
                            height={height}
                            backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
                            zIndex={51}
                          />
                        ) : null}

                        {newSessionModalOpen && !folderPickerForNewSession ? (
                          <Drawn from={[newSessionProviderCell, newSessionCwdCell, newSessionScratchCell, newSessionBusyCell]}>
                            {() => {
                              const newSessionProvider = newSessionProviderCell.get(),
                                newSessionCwd = newSessionCwdCell.get(),
                                newSessionScratch = newSessionScratchCell.get(),
                                newSessionBusy = newSessionBusyCell.get()
                              return (
                                <NewSessionModal
                                  theme={theme}
                                  width={width}
                                  height={height}
                                  provider={newSessionProvider}
                                  cwd={newSessionCwd}
                                  scratch={newSessionScratch}
                                  onToggleScratch={() => setNewSessionScratch((current) => !current)}
                                  busy={newSessionBusy}
                                  onCycleProvider={cycleNewSessionProvider}
                                  onBrowseFolder={openNewSessionFolderPicker}
                                  onCreate={submitNewSession}
                                  onClose={() => {
                                    setNewSessionModalOpen(false)
                                    setNewSessionScratch(false)
                                  }}
                                  onKeyHandlerReady={(handler) => {
                                    newSessionKeyHandlerRef.current = handler
                                  }}
                                />
                              )
                            }}
                          </Drawn>
                        ) : null}

                        {pluginOverlay ? (
                          <Drawn from={[pluginOpenRequestsCell, scopedRepositoryOverlayCell, checkpointFocusPromptCell]}>
                            {() => {
                              const pluginOpenRequests = pluginOpenRequestsCell.get(),
                                scopedRepositoryOverlay = scopedRepositoryOverlayCell.get(),
                                checkpointFocusPrompt = checkpointFocusPromptCell.get()
                              return (
                                <Drawn from={[editorInitialPathCell, editorInitialLineCell]}>
                                  {() => {
                                    const editorInitialPath = editorInitialPathCell.get(),
                                      editorInitialLine = editorInitialLineCell.get()
                                    return (
                                      <PluginOverlayHost
                                        pluginOverlay={pluginOverlay}
                                        pluginSessionFor={pluginSessionFor}
                                        pluginSelectedDetail={pluginSelectedDetail}
                                        pluginLiveTranscript={pluginLiveTranscript}
                                        pluginOpenRequests={pluginOpenRequests}
                                        scopedRepository={scopedRepositoryOverlay}
                                        density={density}
                                        showToolCalls={showToolCalls}
                                        splitPaneShouldYield={splitPaneShouldYield}
                                        gitRepoCwd={gitRepoCwd}
                                        gitSessionId={gitSessionId}
                                        pluginServicesFor={pluginServicesFor}
                                        handoffBriefSyntaxStyle={handoffBriefSyntaxStyle}
                                        editorInitialPath={editorInitialPath}
                                        editorInitialLine={editorInitialLine}
                                        checkpointFocusPrompt={checkpointFocusPrompt}
                                        runCommandForPlugin={runCommandForPlugin}
                                        theme={theme}
                                        composerAccentColor={composerAccentColor}
                                        width={width}
                                        height={height}
                                        closePluginOverlay={closePluginOverlay}
                                        offerPopoverPlacement={viewDraft ? undefined : offerPopoverPlacement}
                                        registerPluginOverlayKeys={registerPluginOverlayKeys}
                                      />
                                    )
                                  }}
                                </Drawn>
                              )
                            }}
                          </Drawn>
                        ) : null}

                        {attentionOpen ? (
                          <box
                            position="absolute"
                            top={0}
                            left={0}
                            width={width}
                            height={height}
                            backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
                            zIndex={49}
                          />
                        ) : null}

                        {attentionOpen ? (
                          <Drawn from={[attentionRespondingIdCell]}>
                            {() => {
                              const attentionRespondingId = attentionRespondingIdCell.get()
                              return (
                                <Drawn from={[attentionItemsCell]}>
                                  {() => {
                                    const attentionItems = attentionItemsCell.get()
                                    return (
                                      <AttentionInboxPopover
                                        items={attentionItems}
                                        theme={theme}
                                        width={width}
                                        height={height}
                                        respondingId={attentionRespondingId}
                                        onRespond={(item, response) => {
                                          void respondToAttentionItem(item, response)
                                        }}
                                        onOpenSession={openAttentionSession}
                                        onDismiss={dismissAttentionItem}
                                        onClose={() => setAttentionOpen(false)}
                                        onKeyHandlerReady={(handler) => {
                                          attentionKeyHandlerRef.current = handler
                                        }}
                                        onDetach={() => offerPopoverPlacement('attention')}
                                      />
                                    )
                                  }}
                                </Drawn>
                              )
                            }}
                          </Drawn>
                        ) : null}

                        {fileHistoryPath && gitRepoCwd ? (
                          <PluginSurfaceHost
                            surfaceId="file-history"
                            placement="overlay"
                            cwd={gitRepoCwd}
                            repositorySessionId={gitSessionId}
                            path={fileHistoryPath}
                            provided={fileHistoryServices}
                            runCommand={runCommandForPlugin}
                            theme={theme}
                            accent={composerAccentColor}
                            width={width}
                            height={height}
                            focused
                            // Above whichever overlay opened it; the root's modal scrim dims what is beneath.
                            zIndex={MODAL_CONTENT_Z_INDEX}
                            scrim={false}
                            onClose={closeFileHistory}
                            onDetach={() => offerPopoverPlacement('file-history')}
                            onKeyHandlerReady={registerFileHistoryKeys}
                          />
                        ) : null}

                        <Drawn from={[composerBackdropHoleCell]}>
                          {() => {
                            const composerBackdropHole = composerBackdropHoleCell.get()
                            return composerWindowOpen && !presentationHidesComposer
                              ? rectsAround(width, height, bodyRect(composerBackdropHole)).map((rect, index) => (
                                  <box
                                    key={`composer-backdrop:${index}`}
                                    id={`composer-backdrop:${index}`}
                                    position="absolute"
                                    top={rect.y}
                                    left={rect.x}
                                    width={rect.width}
                                    height={rect.height}
                                    backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
                                    zIndex={59}
                                  />
                                ))
                              : null
                          }}
                        </Drawn>

                        <Drawn from={[composerHistoryOpenCell, composerStashOpenCell]}>
                          {() => {
                            const composerHistoryOpen = composerHistoryOpenCell.get(),
                              composerStashOpen = composerStashOpenCell.get()
                            return (
                              <ComposerWindow
                                runWidgetCommand={runComposerWindowWidgetCommand}
                                composerWindowOpen={composerWindowOpen}
                                presentationHidesComposer={presentationHidesComposer}
                                composerWindowTop={composerWindowTop}
                                composerWindowLeft={composerWindowLeft}
                                composerWindowWidth={composerWindowWidth}
                                composerWindowHeight={composerWindowHeight}
                                composerAccentColor={composerAccentColor}
                                theme={theme}
                                composerWindowBorderTitle={composerWindowBorderTitle}
                                composerTextareaRef={composerTextareaRef}
                                composerWindowHeaderHeight={composerWindowHeaderHeight}
                                composerWindowMetaSegmentsCell={composerWindowMetaSegmentsCell}
                                composerWindowContentWidth={composerWindowContentWidth}
                                composerWindowEditorHeight={composerWindowEditorHeight}
                                renderComposerTextarea={renderComposerTextarea}
                                submitComposerFromWindow={submitComposerFromWindow}
                                composerWindowTextareaWidth={composerWindowTextareaWidth}
                                renderComposerMentionPanel={renderComposerMentionPanel}
                                composerHistoryOpen={composerHistoryOpen}
                                composerStashOpen={composerStashOpen}
                                renderComposerSlashPanel={renderComposerSlashPanel}
                                renderComposerHistoryPanel={renderComposerHistoryPanel}
                                renderComposerStashPanel={renderComposerStashPanel}
                                renderComposerRewindPanel={renderComposerRewindPanel}
                                renderComposerQueuePanel={renderComposerQueuePanel}
                                composerWindowFooterHeight={composerWindowFooterHeight}
                                composerWindowFooterStatsWidth={composerWindowFooterStatsWidth}
                                composerSlashHint={composerSlashHint}
                                composerDraftState={composerDraftState}
                                composerWindowDraftFor={composerWindowDraftFor}
                                composerWindowFooterHintWidth={composerWindowFooterHintWidth}
                                composerWindowSendingHintSegments={composerWindowSendingHintSegments}
                                composerWindowFooterHint={composerWindowFooterHint}
                              />
                            )
                          }}
                        </Drawn>

                        <Drawn from={[secondaryDividerHoveredCell]}>
                          {() => {
                            const secondaryDividerHovered = secondaryDividerHoveredCell.get()
                            return (
                              <Drawn from={[splitDividerDraggingCell]}>
                                {() => {
                                  const splitDividerDragging = splitDividerDraggingCell.get()
                                  return (
                                    <GridSecondDivider
                                      arrangedVisible={arrangedVisible}
                                      fullscreenMode={fullscreenMode}
                                      windowZoom={windowZoom}
                                      splitArrangement={splitArrangement}
                                      arrangedLayout={arrangedLayout!}
                                      rectOf={bodyRectOf}
                                      windowAreaRect={bodyWindowAreaRect}
                                      setSecondaryDividerHovered={setSecondaryDividerHovered}
                                      setSplitDividerDragging={setSplitDividerDragging}
                                      secondaryDividerHovered={secondaryDividerHovered}
                                      splitDividerDragging={splitDividerDragging}
                                      theme={theme}
                                    />
                                  )
                                }}
                              </Drawn>
                            )
                          }}
                        </Drawn>

                        {/* Every border between neighbouring panes: the frame before it, its
          right or bottom border, redrawn so it is hittable, and dragged. */}
                        <Drawn from={[hoveredWindowBorderCell]}>
                          {() => {
                            const hoveredWindowBorder = hoveredWindowBorderCell.get()
                            return (
                              <Drawn from={[splitDividerDraggingCell]}>
                                {() => {
                                  const splitDividerDragging = splitDividerDraggingCell.get()
                                  return (
                                    <WindowGroupDividers
                                      fullscreenMode={fullscreenMode}
                                      windowZoom={windowZoom}
                                      windowSurfacePeek={windowSurfacePeek}
                                      fittedWindows={fittedWindows}
                                      rectOf={bodyRectOf}
                                      hoveredWindowBorder={hoveredWindowBorder}
                                      splitDividerDragging={splitDividerDragging}
                                      setHoveredWindowBorder={setHoveredWindowBorder}
                                      setSplitDividerDragging={setSplitDividerDragging}
                                      theme={theme}
                                    />
                                  )
                                }}
                              </Drawn>
                            )
                          }}
                        </Drawn>

                        {treeGeometry && !fullscreenMode && windowZoom === null && !windowSurfacePeek
                          ? treeGeometry.dividers.map((divider) => {
                              const area = bodyRectOf('window-area')
                              if (!area) return null
                              const vertical = divider.axis === 'x'
                              return (
                                <box
                                  key={`tree-divider:${divider.path}`}
                                  id={`tree-divider:${divider.path}`}
                                  position="absolute"
                                  left={area.x + divider.rect.x + (vertical ? divider.firstExtent - 1 : 1)}
                                  top={area.y + divider.rect.y + (vertical ? 1 : divider.firstExtent - 1)}
                                  width={vertical ? 1 : Math.max(1, divider.rect.width - 2)}
                                  height={vertical ? Math.max(1, divider.rect.height - 2) : 1}
                                  zIndex={40}
                                  onMouseDown={(event) => {
                                    if (event.button === 0) {
                                      event.stopPropagation()
                                      treeDividerActivePathRef.current = divider.path
                                      treeDividerCheckpointedRef.current = false
                                      setTreeDividerDrag(divider.path)
                                    }
                                  }}
                                  onMouseDrag={(event) => {
                                    event.stopPropagation()
                                    dragTreeDivider(divider.path, event)
                                  }}
                                  onMouseUp={(event) => {
                                    event.stopPropagation()
                                    dragTreeDivider(divider.path, event)
                                    treeDividerActivePathRef.current = null
                                    treeDividerCheckpointedRef.current = false
                                    setTreeDividerDrag(null)
                                  }}
                                >
                                  <Drawn from={[treeDividerDragCell]}>
                                    {() => {
                                      const treeDividerDrag = treeDividerDragCell.get()
                                      return (
                                        <text
                                          fg={!showBorders ? theme.bg : treeDividerDrag === divider.path ? theme.cyan : theme.border}
                                          selectable={false}
                                          wrapMode="none"
                                        >
                                          {vertical
                                            ? Array(Math.max(1, divider.rect.height - 2))
                                                .fill(showBorders ? '│' : ' ')
                                                .join('\n')
                                            : (showBorders ? '─' : ' ').repeat(Math.max(1, divider.rect.width - 2))}
                                        </text>
                                      )
                                    }}
                                  </Drawn>
                                </box>
                              )
                            })
                          : null}
                        <Drawn from={[treeDividerDragCell]}>
                          {() => {
                            const treeDividerDrag = treeDividerDragCell.get()
                            return treeDividerDrag !== null ? (
                              <box
                                id="tree-divider-drag"
                                position="absolute"
                                left={0}
                                top={0}
                                width={width}
                                height={height}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
                                zIndex={58}
                                onMouseDrag={(event) => {
                                  event.stopPropagation()
                                  dragTreeDivider(treeDividerDrag, event)
                                }}
                                onMouseUp={(event) => {
                                  event.stopPropagation()
                                  dragTreeDivider(treeDividerDrag, event)
                                  treeDividerActivePathRef.current = null
                                  treeDividerCheckpointedRef.current = false
                                  setTreeDividerDrag(null)
                                }}
                              />
                            ) : null
                          }}
                        </Drawn>
                        <Drawn from={[treeDividerDragCell]}>
                          {() => {
                            const treeDividerDrag = treeDividerDragCell.get()
                            return treeDividerDrag !== null
                              ? (() => {
                                  const divider = treeGeometry?.dividers.find((entry) => entry.path === treeDividerDrag)
                                  const area = bodyRectOf('window-area')
                                  if (!divider || !area) return null
                                  const vertical = divider.axis === 'x'
                                  const extent = vertical ? divider.rect.width : divider.rect.height
                                  return (
                                    <ResizeReadout
                                      id="tree-divider-readout"
                                      left={Math.max(0, Math.min(width - 26, area.x + divider.rect.x + (vertical ? divider.firstExtent + 1 : 2)))}
                                      top={Math.max(0, Math.min(height - 1, area.y + divider.rect.y + (vertical ? 1 : divider.firstExtent)))}
                                      width={Math.min(26, width)}
                                      theme={theme}
                                      label={`${divider.firstExtent} / ${extent - divider.firstExtent} ${vertical ? 'cols' : 'rows'}`}
                                    />
                                  )
                                })()
                              : null
                          }}
                        </Drawn>
                        <Drawn from={[splitDividerDraggingCell]}>
                          {() => {
                            const splitDividerDragging = splitDividerDraggingCell.get()
                            return splitDividerDragging ? (
                              // The divider drag, held by a full-screen layer for the same reason as the panel's.
                              <box
                                position="absolute"
                                top={0}
                                left={0}
                                width={width}
                                height={height}
                                zIndex={1000}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
                                onMouseDrag={(event: { x: number; y: number }) => dragSplitDivider(event)}
                                onMouseUp={() => endSplitDividerDrag()}
                              />
                            ) : null
                          }}
                        </Drawn>

                        <Drawn from={[floatGesturingCell]}>
                          {() => {
                            const floatGesturing = floatGesturingCell.get()
                            return floatGesturing ? (
                              <box
                                id="float-gesture-layer"
                                position="absolute"
                                top={0}
                                left={0}
                                width={width}
                                height={height}
                                zIndex={1000}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
                                onMouseDrag={(event: { x: number; y: number }) => moveFloatGesture(event)}
                                onMouseUp={(event: { x: number; y: number }) => endFloatGesture(event)}
                              />
                            ) : null
                          }}
                        </Drawn>
                        <Drawn from={[sessionPressingCell]}>
                          {() => {
                            const sessionPressing = sessionPressingCell.get()
                            return sessionPressing ? (
                              // Takes the gesture from the press onward (see sessionPressing). Before
                              // the first frame it exists, the row itself still gets the release.
                              <box
                                id="session-press-layer"
                                position="absolute"
                                top={0}
                                left={0}
                                width={width}
                                height={height}
                                zIndex={1000}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
                                onMouseDrag={(event: { x: number; y: number }) => sessionDragHandlers.move(event)}
                                onMouseUp={(event: { x: number; y: number }) => sessionDragHandlers.release(event)}
                              />
                            ) : null
                          }}
                        </Drawn>

                        <Drawn from={[sessionDragCell, windowLayoutPreviewCell, savedWindowLayoutsCell]}>
                          {() => {
                            const projectedWindowGeometry = readProjectedWindowGeometry()
                            if (!projectedWindowGeometry) return null
                            const area = bodyWindowAreaRect()
                            if (!area) return null
                            const top = area.y - windowOverflowRows + projectedWindowGeometry.overflowRows
                            return projectedWindowGeometry.rects.map((rect, index) => (
                              <box
                                key={index}
                                id={`window-preview:${index}`}
                                position="absolute"
                                left={area.x + rect.x}
                                top={top + rect.y}
                                width={rect.width}
                                height={rect.height}
                                zIndex={sessionDragCell.get() ? 899 : MODAL_CONTENT_Z_INDEX - 2}
                                border
                                borderStyle="double"
                                borderColor={theme.cyan}
                                title={` ${index + 1} `}
                                titleColor={theme.cyan}
                              />
                            ))
                          }}
                        </Drawn>
                        <Drawn from={[floatDockHintCell]}>
                          {() => {
                            const floatDockHint = floatDockHintCell.get()
                            return floatDockHint ? (
                              <>
                                <box
                                  id="float-dock-zone"
                                  position="absolute"
                                  top={floatDockHint.rect.y - bodyOrigin.y}
                                  left={floatDockHint.rect.x - bodyOrigin.x}
                                  width={floatDockHint.rect.width}
                                  height={floatDockHint.rect.height}
                                  zIndex={900}
                                  border
                                  borderStyle="double"
                                  borderColor={theme.cyan}
                                />
                                <box
                                  id="float-dock-ghost"
                                  position="absolute"
                                  top={Math.min(Math.max(0, floatDockHint.y - bodyOrigin.y + 1), height - 1)}
                                  left={Math.min(Math.max(0, floatDockHint.x - bodyOrigin.x + 2), Math.max(0, width - floatDockHint.label.length - 5))}
                                  height={1}
                                  zIndex={901}
                                  backgroundColor={theme.surface3}
                                >
                                  <text fg={theme.cyan} wrapMode="none" selectable={false}>{` ⠿ ${floatDockHint.label} `}</text>
                                </box>
                              </>
                            ) : null
                          }}
                        </Drawn>
                        <Drawn from={[sessionDragCell]}>
                          {() => {
                            const sessionDrag = sessionDragCell.get()
                            return (
                              <SessionDragOverlay
                                sessionDrag={sessionDrag && { ...sessionDrag, x: sessionDrag.x - bodyOrigin.x, y: sessionDrag.y - bodyOrigin.y }}
                                rectOf={bodyRectOf}
                                windowAreaRect={bodyWindowAreaRect}
                                nestedDragPreview={readNestedDragPreview()}
                                windowNumberOffset={windowNumberOffset}
                                windowKeyTitle={windowKeyTitle}
                                windowItems={windowItems}
                                hasPrimaryFrame={hasPrimaryFrame}
                                theme={theme}
                                height={height}
                                width={width}
                              />
                            )
                          }}
                        </Drawn>
                        <Drawn from={[splitDividerPointCell]}>
                          {() => {
                            const splitDividerPoint = splitDividerPointCell.get()
                            return (
                              <Drawn from={[splitDividerDraggingCell]}>
                                {() => {
                                  const splitDividerDragging = splitDividerDraggingCell.get()
                                  return (
                                    <SplitDividerLabel
                                      splitDividerDragging={splitDividerDragging}
                                      splitDividerPoint={splitDividerPoint}
                                      width={width}
                                      theme={theme}
                                      fittedWindows={fittedWindows}
                                      splitSecondaryShare={splitSecondaryShare}
                                      arrangedLayout={arrangedLayout}
                                      splitReaderShare={splitReaderShare}
                                      rightPaneWidth={rightPaneWidth}
                                      readerRowBudget={readerRowBudget}
                                    />
                                  )
                                }}
                              </Drawn>
                            )
                          }}
                        </Drawn>

                        {windowControlMode && !windowControlsBlocked ? (
                          <WindowControlOverlay
                            mode={windowControlMode}
                            theme={theme}
                            width={width}
                            height={height}
                            readWindows={readControlWindows}
                            onPick={pickControlWindow}
                            onMenu={openWindowControlMenu}
                          />
                        ) : null}
                        <Drawn from={[contextMenuCell]}>
                          {() => {
                            const contextMenu = contextMenuCell.get()
                            return contextMenu ? (
                              <box
                                id="context-menu-backdrop"
                                position="absolute"
                                top={0}
                                left={0}
                                width={width}
                                height={height}
                                zIndex={MODAL_CONTENT_Z_INDEX}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
                                onMouseDown={() => setContextMenu(null)}
                              />
                            ) : null
                          }}
                        </Drawn>
                        <Drawn from={[contextMenuCell]}>
                          {() => {
                            const contextMenu = contextMenuCell.get()
                            return contextMenu ? (
                              <Drawn from={[controlMenuTargetCell]}>
                                {() => {
                                  const controlMenuTarget = controlMenuTargetCell.get()
                                  return (
                                    <ContextMenu
                                      key={`${controlMenuTarget ?? ''}:${contextMenu.title}:${contextMenu.x}:${contextMenu.y}`}
                                      theme={theme}
                                      x={contextMenu.x - bodyOrigin.x}
                                      y={contextMenu.y - bodyOrigin.y}
                                      title={contextMenu.title}
                                      items={contextMenu.items}
                                      screenWidth={width}
                                      screenHeight={height}
                                      onClose={() => setContextMenu(null)}
                                      onKeyHandlerReady={(handler) => {
                                        contextMenuKeyHandlerRef.current = handler
                                      }}
                                    />
                                  )
                                }}
                              </Drawn>
                            ) : null
                          }}
                        </Drawn>

                        <Drawn from={[windowSwitcherOpenCell, windowBroadcastOpenCell]}>
                          {() => {
                            const windowSwitcherOpen = windowSwitcherOpenCell.get(),
                              windowBroadcastOpen = windowBroadcastOpenCell.get()
                            return windowSwitcherOpen || windowBroadcastOpen ? (
                              <box
                                position="absolute"
                                top={0}
                                left={0}
                                width={width}
                                height={height}
                                zIndex={MODAL_CONTENT_Z_INDEX - 1}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
                              />
                            ) : null
                          }}
                        </Drawn>
                        <Drawn from={[windowSwitcherOpenCell]}>
                          {() => {
                            const windowSwitcherOpen = windowSwitcherOpenCell.get()
                            return windowSwitcherOpen ? (
                              <Drawn from={[recentWindowsOnlyCell]}>
                                {() => {
                                  const recentWindowsOnly = recentWindowsOnlyCell.get()
                                  return (
                                    <WorkspaceOverview
                                      recentOnly={recentWindowsOnly}
                                      controller={workspaceContext.controller}
                                      theme={theme}
                                      width={width}
                                      height={height}
                                      onMove={(node) => {
                                        if (node.workspaceId && node.target) openMoveWorkspaceMenu(node.workspaceId, node.target, node.id.includes(':tab:'))
                                      }}
                                      onShelf={shelfOverviewWindow}
                                      onShelfMany={shelfOverviewWindows}
                                      onRestoreMany={restoreOverviewWindows}
                                      onCreate={
                                        workspacesEnabled
                                          ? (spaceId) => {
                                              setWindowSwitcherOpen(false)
                                              openSpaces(spaceId ? newWorkspaceIn(spaceId) : NEW_SPACE_ID)
                                            }
                                          : undefined
                                      }
                                      onManage={(workspaceId) => {
                                        setWindowSwitcherOpen(false)
                                        openSpaces(workspaceId)
                                      }}
                                      onBatchAction={applyOverviewWindowAction}
                                      onPick={pickOverviewNode}
                                      onClose={() => setWindowSwitcherOpen(false)}
                                      onKeyHandlerReady={(handler) => {
                                        windowSwitcherKeyRef.current = handler
                                      }}
                                    />
                                  )
                                }}
                              </Drawn>
                            ) : null
                          }}
                        </Drawn>
                        <Drawn from={[windowBroadcastOpenCell]}>
                          {() => {
                            const windowBroadcastOpen = windowBroadcastOpenCell.get()
                            return windowBroadcastOpen ? (
                              <WindowBroadcastPopover
                                targets={windowTargets.filter((target) => Boolean(target.session))}
                                theme={theme}
                                width={width}
                                height={height}
                                onSend={sendBroadcastPrompt}
                                onClose={() => setWindowBroadcastOpen(false)}
                                onKeyHandlerReady={(handler) => {
                                  windowBroadcastKeyRef.current = handler
                                }}
                              />
                            ) : null
                          }}
                        </Drawn>
                        {windowPickerOpen ? (
                          // A click anywhere outside the menu closes it, as a menu does. At the
                          // menu's own layer and before it in the tree: one layer down is the
                          // scrim's, which is later in the tree and would take the click.
                          <box
                            id="window-layout-backdrop"
                            position="absolute"
                            top={0}
                            left={0}
                            width={width}
                            height={height}
                            zIndex={MODAL_CONTENT_Z_INDEX}
                            backgroundColor={RGBA.fromValues(0, 0, 0, 0)}
                            onMouseDown={() => setWindowPickerOpen(false)}
                          />
                        ) : null}
                        {windowPickerOpen ? (
                          <Drawn from={[savedWindowLayoutsCell, windowLayoutPreviewCell, sessionDragCell]}>
                            {() => {
                              const projectedWindowGeometry = readProjectedWindowGeometry()
                              return (
                                <Drawn from={[savedWindowLayoutsCell]}>
                                  {() => {
                                    const savedWindowLayouts = savedWindowLayoutsCell.get()
                                    return (
                                      <WindowLayoutPicker
                                        theme={theme}
                                        width={width}
                                        height={height}
                                        current={currentWindowLayoutAction}
                                        fullscreen={fullscreenMode}
                                        saved={savedWindowLayouts.map((entry) => ({ id: entry.id, name: entry.name, detail: describeSavedLayout(entry) }))}
                                        onSave={(name) => saveCurrentWindowLayout(name)}
                                        onRename={(id, name) => editSavedWindowLayout(id, name)}
                                        onUpdate={(id) => editSavedWindowLayout(id)}
                                        onPreview={setWindowLayoutPreview}
                                        previewLines={projectedWindowGeometry?.lines}
                                        previewDetail={projectedWindowGeometry?.detail}
                                        onRestore={(id) => restoreWindowLayout(id)}
                                        onDelete={(id) => deleteSavedWindowLayout(id)}
                                        onPick={(action) => applyWindowLayout(action)}
                                        onClose={() => {
                                          windowLayoutRestoreRequestRef.current += 1
                                          setWindowPickerOpen(false)
                                        }}
                                        onKeyHandlerReady={setWindowPickerKeyHandler}
                                      />
                                    )
                                  }}
                                </Drawn>
                              )
                            }}
                          </Drawn>
                        ) : null}

                        <Drawn from={[surfacePanelResizingCell]}>
                          {() => {
                            const surfacePanelResizing = surfacePanelResizingCell.get()
                            return (
                              <SurfacePanelResizeLayer
                                surfacePanelResizing={surfacePanelResizing}
                                width={width}
                                height={height}
                                surfacePanelResizeFromRef={surfacePanelResizeFromRef}
                                surfacePanelAtBottom={surfacePanelAtBottom}
                                resizeSurfacePanelBy={resizeSurfacePanelBy}
                                setSurfacePanelResizing={setSurfacePanelResizing}
                              />
                            )
                          }}
                        </Drawn>

                        {/* Drawn at the root, over every piece of chrome: inside the main area they
          sat under the tab strip, the spaces bar and the window title buttons. */}
                        <Drawn from={[commandPaletteOpenCell]}>
                          {() => {
                            const commandPaletteOpen = commandPaletteOpenCell.get()
                            return (
                              <CommandPaletteOverlay
                                commandPaletteOpen={commandPaletteOpen}
                                width={width}
                                height={height}
                                palette={commandPalette}
                                commands={availablePaletteCommands}
                                top={presentationFocusMode ? 2 : 4}
                                theme={theme}
                                mouse={commandPaletteMouse}
                              />
                            )
                          }}
                        </Drawn>
                        <Drawn from={[chordHelpCell]}>
                          {() => {
                            const chordHelp = chordHelpCell.get()
                            return (
                              <ChordHelpOverlay
                                chordHelp={chordHelp}
                                width={width}
                                height={height}
                                areaHeight={height}
                                composerDockHeight={0}
                                composerStatusBlockHeight={0}
                                toasts={toasts}
                                theme={theme}
                                mouse={chordHelpMouse}
                              />
                            )
                          }}
                        </Drawn>
                        <Drawn from={[remoteCoordinatorTargetCell, contextMenuCell, windowSwitcherOpenCell]}>
                          {() => {
                            const remoteCoordinatorTarget = remoteCoordinatorTargetCell.get(),
                              contextMenu = contextMenuCell.get(),
                              windowSwitcherOpen = windowSwitcherOpenCell.get()
                            return (
                              <PluginWidgetHost
                                slot="viewport"
                                theme={theme}
                                width={width}
                                height={height}
                                zIndex={remoteCoordinatorTarget || contextMenu || windowSwitcherOpen || windowControlMode ? MODAL_SCRIM_Z_INDEX - 3 : 80}
                              />
                            )
                          }}
                        </Drawn>

                        {modalScrimOpen ? (
                          <box position="absolute" top={0} left={0} width={width} height={height} renderAfter={paintModalScrim} zIndex={MODAL_SCRIM_Z_INDEX} />
                        ) : null}

                        <Drawn from={[pluginManagerOpenCell]}>
                          {() => {
                            const pluginManagerOpen = pluginManagerOpenCell.get()
                            return pluginManagerOpen ? (
                              <PluginManagerPopover
                                theme={theme}
                                width={width}
                                height={height}
                                context={{
                                  hasSession: Boolean(selectedSession),
                                  hasRepository: Boolean(gitRepoCwd),
                                  provider: selectedSession?.provider ?? (provider === 'all' ? undefined : provider),
                                }}
                                onOpenCommand={runPluginCommandId}
                                onClose={() => setPluginManagerOpen(false)}
                                onKeyHandlerReady={(handler) => {
                                  pluginManagerKeyHandlerRef.current = handler
                                }}
                                onNotice={showNotice}
                              />
                            ) : null
                          }}
                        </Drawn>

                        {worktreeModalOpen || (worktreeConfirm && hasWorktreeTask) ? (
                          // The worktree-tasks plugin draws the prompts; this host runs the git work and keeps what is open.
                          <PluginSurfaceHost
                            surfaceId={worktreeConfirm ? 'worktree-confirm' : 'worktree-new'}
                            placement="overlay"
                            zIndex={MODAL_CONTENT_Z_INDEX}
                            scrim={false}
                            provided={pluginServices}
                            runCommand={runCommandForPlugin}
                            theme={theme}
                            width={width}
                            height={height}
                            focused
                            onClose={() => {
                              if (worktreeConfirm) setWorktreeConfirm(null)
                              else {
                                setWorktreeModalOpen(false)
                                setWorktreeDraft('')
                              }
                            }}
                            onKeyHandlerReady={(handler) => {
                              worktreeKeyHandlerRef.current = handler
                            }}
                          />
                        ) : null}

                        {teammatesModalOpen ? (
                          // Its state is the interactive coordinator store's: open while that is,
                          // and closing it closes the panel, not the team.
                          <PluginSurfaceHost
                            surfaceId="teammates"
                            placement="overlay"
                            // It turns on the root's modal scrim, so its frame must sit above it, or the
                            // whole panel is dimmed with what is behind it.
                            zIndex={MODAL_CONTENT_Z_INDEX}
                            scrim={false}
                            provided={pluginServices}
                            runCommand={runCommandForPlugin}
                            theme={theme}
                            width={width}
                            height={height}
                            focused
                            onClose={closeInteractiveCoordinator}
                            onDetach={offerTeammatesPlacement}
                            onKeyHandlerReady={registerTeammatesKeys}
                          />
                        ) : null}

                        {themeMenuOpen ? (
                          // The theme-picker plugin: this host keeps whether the menu is open and the theme to restore.
                          <PluginSurfaceHost
                            surfaceId="theme-picker"
                            placement="overlay"
                            scrim={false}
                            provided={pluginServices}
                            runCommand={runCommandForPlugin}
                            theme={theme}
                            width={width}
                            height={height}
                            focused
                            onClose={closeThemeMenu}
                            onKeyHandlerReady={(handler) => {
                              themeMenuKeyHandlerRef.current = handler
                            }}
                          />
                        ) : null}

                        <Drawn from={[remoteCoordinatorTargetCell]}>
                          {() => {
                            const remoteCoordinatorTarget = remoteCoordinatorTargetCell.get()
                            return remoteCoordinatorTarget ? (
                              <RemoteCoordinatorPopover
                                key={JSON.stringify(remoteCoordinatorTarget)}
                                target={remoteCoordinatorTarget}
                                theme={theme}
                                width={width}
                                height={height}
                                onClose={() => setRemoteCoordinatorTarget(null)}
                                onKeyHandlerReady={(handler) => {
                                  remoteCoordinatorKeyHandlerRef.current = handler
                                }}
                              />
                            ) : null
                          }}
                        </Drawn>

                        {!fullscreenMode ? <PluginWidgetHost slot="corner" theme={theme} width={width} height={height} zIndex={48} /> : null}

                        <Drawn from={[exitConfirmOpenCell]}>
                          {() => {
                            const exitConfirmOpen = exitConfirmOpenCell.get()
                            return exitConfirmOpen ? (
                              <box
                                position="absolute"
                                top={0}
                                left={0}
                                width={width}
                                height={height}
                                backgroundColor={RGBA.fromValues(0, 0, 0, 0.35)}
                                zIndex={89}
                              />
                            ) : null
                          }}
                        </Drawn>

                        <Drawn from={[exitCleanupInProgressCell]}>
                          {() => {
                            const exitCleanupInProgress = exitCleanupInProgressCell.get()
                            return (
                              <Drawn from={[exitConfirmOpenCell]}>
                                {() => {
                                  const exitConfirmOpen = exitConfirmOpenCell.get()
                                  return (
                                    <Drawn from={[runningSessionsCell]}>
                                      {() => {
                                        const runningSessions = runningSessionsCell.get()
                                        return (
                                          <ExitConfirmOverlay
                                            exitConfirmOpen={exitConfirmOpen}
                                            width={width}
                                            composerSendState={composerSendState}
                                            runningSessions={runningSessions}
                                            exitCleanupInProgress={exitCleanupInProgress}
                                            height={height}
                                            theme={theme}
                                          />
                                        )
                                      }}
                                    </Drawn>
                                  )
                                }}
                              </Drawn>
                            )
                          }}
                        </Drawn>
                      </TuiIconSetContext.Provider>
                    </box>
                  </EngineeringFrame>
                </box>
                {paneResize.layer}
              </LiveTurnProvider>
            </PaneResizeProvider>
          </BordersContext.Provider>
        </FocusStripeContext.Provider>
      </TuiIconSetContext.Provider>
    </TuiPopupIconSetContext.Provider>
  )
  markRootRender(false)
  return workspace
}
