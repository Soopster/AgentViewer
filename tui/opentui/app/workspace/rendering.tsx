/** @jsxImportSource @opentui/react */
// Drawing windows and surfaces.
import { type WindowSurfaceId, isDoubleClick } from '../SplitTranscriptPane'
import { runRenderSurfaceWindow, runRenderSurfaceBodyInner } from '../actions/windowRender'
import type { Session } from '../../../../lib/types'
import type { WindowItem } from '../types'
import { useDistinctState } from '../../useDistinctState'
import { useRef, useLayoutEffect } from 'react'
import { LayoutEvents } from '@opentui/core'
import { useRenderSurfaceLayerGroup } from '../slices/renderSurfaceLayer'
import { runComposerDraftPersistEffect } from '../effects/composer'
import { type WindowSurfaceKind, surfaceKindOf } from '../../windowSurfaceNames'
import { EngineeringInspectorWindow } from '../../engineering/EngineeringInspectorWindow'
import { WorkspaceViewContext } from '../../workspaceContext'
import { isPopoverWindowKind, POPOVER_WINDOWS } from '../../popoverWindows'
import { surfaceViewNamespace, migratePanelViewState } from '../../windowViewState'
import { SectionFrame } from '../borders'
import { WindowButton } from '../../WindowButton'
import { runSurfacePanelElement } from '../derived/readerChrome'
import { usePaneResize } from '../../paneResize'
import {
  MIN_SIDEBAR_WIDTH,
  CHAT_COMPOSER_MIN_HEIGHT,
  COMPOSER_MIN_HEIGHT,
  SURFACE_PANEL_MIN_WIDTH,
  SURFACE_PANEL_MIN_ROWS,
  TASK_PANEL_MIN_WIDTH,
  MIN_READER_WIDTH,
} from '../layoutConstants'
import { writeTuiSidebarWidth } from '../../../../lib/tui/service'
import { useDerived } from '../../cell'
import { getPluginSurface } from '../../../../lib/plugins/catalog'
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
import type { SessionActions } from './sessionActions'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginHost } from './pluginCommands'
import type { PluginServices } from './services'
import type { WindowMoves } from './arrangement'
import type { WindowFocus } from './focus'
import type { WindowOverview } from './windowOverview'
import type { Later } from './later'

export type WindowRendering = ReturnType<typeof useWindowRendering>

export function useWindowRendering({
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
  sessionActions,
  position,
  presentation,
  layouts,
  surfaces,
  pluginCommands,
  services,
  arrangement,
  focus,
  windowOverview,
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
  sessionActions: SessionActions
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  surfaces: SurfaceWindows
  pluginCommands: PluginHost
  services: PluginServices
  arrangement: WindowMoves
  focus: WindowFocus
  windowOverview: WindowOverview
  later: Later
}) {
  const { selectedSessionKey } = props
  const {
    themeMode,
    workspaceContext,
    spacesMenuOpenCell,
    writeWorkspaceDraft,
    writeWorkspaceDraftParts,
    renderer,
    terminalWidth,
    terminalHeight,
    density,
    diffLayout,
    agentToolCursorByGroupKeyCell,
    transcriptView,
    isChatLikeView,
    viewDraft,
    viewSpec,
    embeddedComposer,
    transcriptWidth,
    stickyHeaders,
    lightweightWindows,
    fullscreenMode,
    splitOrientation,
    splitReaderLast,
    treeDividerDragCell,
    watchedCoordinator,
    windowPickerOpen,
    windowSwitcherOpenCell,
    windowBroadcastOpenCell,
    windowSurfacePeek,
    windowSurfaces,
    windowSurfaceMeta,
    popoverTabs,
    popoverTabFrameRef,
    shownPopoverTab,
    engineeringLayout,
    height,
    manualComposerHeight,
    setManualComposerHeight,
    surfaceTitleClicksRef,
    floatingWindow,
    windowSurfaceKeysRef,
    windowSurfaceCaptureRef,
    windowControlMode,
    contextMenuCell,
    sessionDragCell,
    sessionPressingCell,
    splitDividerDraggingCell,
    readerTitleClickRef,
    sessionDragImplRef,
    splitPaneActions,
    floatGestureHandlers,
    sessionDragHandlers,
    splitChordPendingCell,
    chordHelpCell,
    commandChordPendingCell,
    splitFocusIndex,
    splitPaneShouldYield,
    registerSplitPaneHandle,
  } = shell
  const {
    sidebarWidthPreference,
    setSidebarWidthPreference,
    taskPanelWidth,
    setTaskPanelWidth,
    taskPanelExpanded,
    setTaskPanelExpanded,
    setSurfacePanelOpen,
    surfacePanelFocused,
    setSurfacePanelFocused,
    surfacePanelWidth,
    setSurfacePanelWidth,
    surfacePanelRows,
    setSurfacePanelRows,
    setSurfacePanelResizing,
    surfacePanelResizeFromRef,
    surfacePanelExpanded,
    setSurfacePanelExpanded,
    surfacePanel,
    setSurfacePanel,
    surfacePanelKeyHandlerRef,
    surfacePluginKeyRef,
    surfacePluginKeyCaptureRef,
    showToolCalls,
    surfacePanelPlacement,
    sessionDetail,
    liveSubagentsCell,
  } = selection
  const {
    setError,
    setFocusedPane,
    providerMenuOpenCell,
    themeMenuOpen,
    transcriptViewMenuOpenCell,
    commandPaletteOpenCell,
    exitConfirmOpenCell,
    editorInitialPathCell,
    editorInitialLineCell,
    newSessionModalOpen,
    folderPickerForNewSession,
    pluginOverlay,
    pluginOpenRequestsCell,
    pluginManagerOpenCell,
    attentionOpen,
    attentionRespondingIdCell,
    worktreeModalOpen,
    worktreeConfirm,
    fileHistoryPath,
    composerSessions,
    awaitingPersistedTurn,
    searchMode,
    sessionSearchMode,
    bookmarkKeysCell,
    setFollowTail,
    renameDraftCell,
    composerActive,
    setComposerDraft,
    composerDraftStorageKeyRef,
    composerLiveTodosCell,
    composerPromptPartsRef,
    composerStashOpenCell,
    composerHistoryOpenCell,
    composerSendState,
    composerActivitySessionKey,
    reattachedRunning,
    hasLiveText,
    liveTranscriptMessages,
    speakingSubagentIds,
    modelPickerOpenCell,
    thinkingModeCell,
    tabSelectRef,
    accessoryModal,
    composerTextareaRef,
    liveTranscriptBaselineRef,
    composerDraftRef,
    teammatesModalOpen,
    remoteCoordinatorTargetCell,
    loader,
  } = interaction
  const { theme, densityState, effectiveFocus, selectedSession } = lifecycle
  const { attentionItemsCell, composerAccentColor } = attention
  const { readPanelMessages, visibleTranscriptCards, reportSelectedWindowCursor, jumpToTranscriptIndex } = transcript
  const { normalizedSearchQueryCell, gitRepoCwd, gitSessionId, shouldEnableSyntaxHighlighting, syntaxStyle, handoffBriefSyntaxStyle } = rail
  const {
    composerDockHeight,
    appendDiffCommentPromptToComposer,
    surfacePanelVisible,
    surfacePanelAtBottom,
    surfacePanelMaxRows,
    effectiveSurfacePanelRows,
    mainContentHeight,
    maxTaskPanelWidth,
    effectiveTaskPanelWidth,
    surfacePanelMaxWidth,
    effectiveSurfacePanelWidth,
    rightPanelsWidth,
    maxSidebarWidth,
    sidebarWidth,
    verticalTabsWidth,
    readerAreaWidth,
    windowZoom,
  } = composer
  const {
    primaryLeaf,
    windowNumberOffset,
    treeGeometry,
    windowAreaHeight,
    fittedWindows,
    visibleSplitPaneCount,
    fittedWindowKeys,
    floatingKey,
    liveWindowStacks,
    windowStackFor,
    popoverTabFocused,
    reportWindowActivity,
    openTabByKey,
    badgeForWindow,
    chromeWindowIndex,
    splitPaneLiveMessages,
    splitPaneRunningKeys,
  } = geometry
  const { visibleTabSessions, pinnedRowCount, tabWidth, surfacePanelHeight, imessageStyle, transcriptDiffControls, selectAgentTool } = reader
  const { respondToAttentionItem, openAttentionSession, dismissAttentionItem } = sessionActions
  const { activeSearchKeyCell, showNotice } = position
  const { noteTranscriptLinkPress, openCardAsyncQuestions, openTranscriptLinkAt, toggleSurfacePanelPlacement } = presentation
  const { openSurfaceWindowMenu } = layouts
  const { openSurfaceWindow, closeSurfaceWindow, windowSurfaceTitle, pinnedSessionOf, closePopoverTab } = surfaces
  const { runCommandForPlugin } = pluginCommands
  const {
    pluginServicesFor,
    pluginSessionFor,
    pluginLiveTranscript,
    windowPluginServices,
    surfacePluginCaptureChange,
    fileHistoryServices,
    pluginSelectedDetail,
  } = services
  const { moveSurfaceToPanel, windowKeyTitle, activateWindowTab, closeWindowTab, startFloatGesture, moveFloatGesture, endFloatGesture, rectOf } = arrangement
  const { focusSplitPane, focusReaderFromSplit, toggleWindowZoom } = focus
  const { windowControlsBlocked, openWindowControlMenu } = windowOverview

  // The frame drawn outside the windows: a popover tab, when one is shown.
  const readerFrameNode = () => (shownPopoverTab ? (popoverTabFrameRef.current?.() ?? null) : null)

  // Zoom hides the other windows rather than unmounting them, so nothing
  // reloads on the way in or out: every window keeps its parent, and the
  // zoomed one (and its row or column) is given the whole area.
  const zooming = windowZoom !== null && !windowSurfacePeek
  const zoomedIndex = zooming && typeof windowZoom === 'number' ? windowZoom : null
  const windowHiddenByZoom = (index: number) => zooming && index !== zoomedIndex
  const zoomAware = (index: number, size: { width: number; height: number; boxHeight: number | undefined }) =>
    zoomedIndex === index ? { width: readerAreaWidth, height: windowAreaHeight, boxHeight: windowAreaHeight } : size

  // A surface in the layout: the side panel's view of it, in a window frame.
  // `place` puts the frame in the surface layer (absolute, over its slot's
  // placeholder, which keeps the `split-pane:i` id) rather than in the flow.
  const renderSurfaceWindow = (
    surface: WindowSurfaceId,
    index: number,
    size: { width: number; height: number; boxHeight: number | undefined },
    hidden = false,
    place?: { x: number; y: number; zIndex: number },
  ) =>
    runRenderSurfaceWindow(
      {
        splitFocusIndex,
        moveFloatGesture,
        endFloatGesture,
        sessionDragHandlers,
        theme,
        windowSurfaceTitle,
        openSurfaceWindowMenu,
        surfacePanelFocused,
        setSurfacePanelFocused,
        focusSplitPane,
        renderer,
        startFloatGesture,
        surfaceTitleClicksRef,
        toggleWindowZoom,
        sessionDragImplRef,
        renderWindowTabs,
        openWindowControlMenu,
        moveSurfaceToPanel,
        openLayout: splitPaneActions.openLayout,
        closeSurfaceWindow,
        renderSurfaceBody,
        composerActive,
      },
      surface,
      index,
      size,
      hidden,
      place,
    )

  // A surface window in the flow is only its slot: the frame itself is drawn by
  // the surface layer, so moving it between rows, tabbing it or floating it
  // never remounts what it is showing.
  const renderWindowItem = (item: WindowItem, index: number, size: { width: number; height: number; boxHeight: number | undefined }, hidden = false) =>
    item.kind === 'session' ? (
      renderSplitPane(item.session, index, size, hidden)
    ) : (
      <box key={`surface-slot:${item.surface}`} id={`split-pane:${index}`} visible={!hidden} width={size.width} height={size.boxHeight} flexShrink={0} />
    )

  // For KeptWindows: what a hidden transcript would miss, and which may not be hidden at all.
  const keptScope = [readerAreaWidth, windowAreaHeight, themeMode, density, showToolCalls, diffLayout, transcriptView, transcriptWidth].join(' ')
  const windowBusy = (key: string) => splitPaneRunningKeys.has(key) || Boolean(splitPaneLiveMessages.get(key)?.length)
  const transcriptBytes = (key: string) => loader.bytesOf(key)
  const isTab = (key: string) => openTabByKey.has(key)
  const holdTranscript = (session: Session) => loader.retainReader(session, density, showToolCalls)

  // Every surface the windows own, in one parent keyed by id: laid out over its
  // slot, hidden while it is a background tab or past what fits, or floating.
  // React keeps a child mounted while its key stays under the same parent, and
  // a mounted surface keeps its view — the file shown, the diff's cursor, the PR.
  const [, setSurfaceGeometryEpoch] = useDistinctState(0)
  // Only surface windows are placed from the laid-out frames; with none, a new geometry has nothing
  // to move, and re-rendering the root for it cost two renders on every workspace switch.
  const surfaceGeometryUsedRef = useRef(false)
  surfaceGeometryUsedRef.current = windowSurfaces.length > 0 || liveWindowStacks.length > 0 || Boolean(floatingKey)
  useLayoutEffect(() => {
    let signature = ''
    const measure = () => {
      const area = rectOf('window-area')
      const slots = Array.from({ length: visibleSplitPaneCount }, (_, index) => rectOf(`split-pane:${index}`))
      const next = JSON.stringify([area, slots])
      if (next === signature) return
      signature = next
      if (surfaceGeometryUsedRef.current) setSurfaceGeometryEpoch((epoch) => epoch + 1)
    }
    renderer.root.on(LayoutEvents.LAYOUT_CHANGED, measure)
    return () => {
      renderer.root.off(LayoutEvents.LAYOUT_CHANGED, measure)
    }
  }, [renderer, visibleSplitPaneCount])
  const renderSurfaceLayerGroup = useRenderSurfaceLayerGroup({
    showTabs: reader.showTabs,
    liveSubagentsCell,
    readerAreaWidth,
    windowAreaHeight,
    treeGeometry,
    visibleSplitPaneCount,
    fittedWindows,
    splitOrientation,
    splitReaderLast,
    fittedWindowKeys,
    zoomedIndex,
    windowSurfaces,
    liveWindowStacks,
    floatingKey,
    windowSurfacePeek,
    renderSurfaceWindow,
    floatingWindow,
    fullscreenMode,
    windowStackFor,
    zooming,
    selectedSessionKey,
    chromeWindowIndex,
    windowNumberOffset,
    primaryLeaf,
    effectiveFocus,
    splitFocusIndex,
    composerActive,
    reportSelectedWindowCursor,
    setFollowTail,
    normalizedSearchQueryCell,
    visibleTranscriptCards,
    activeSearchKeyCell,
    registerSplitPaneHandle,
    theme,
    densityState,
    density,
    showToolCalls,
    // A split may contain Markdown even when the selected session has no
    // expanded prose. Reuse the style already built for the handoff brief.
    syntaxStyle: lightweightWindows && isChatLikeView ? handoffBriefSyntaxStyle : syntaxStyle,
    shouldEnableSyntaxHighlighting: shouldEnableSyntaxHighlighting || (lightweightWindows && isChatLikeView),
    transcriptDiffControls,
    agentToolCursorByGroupKeyCell,
    selectAgentTool,
    thinkingModeCell,
    diffLayout,
    imessageStyle,
    transcriptWidth,
    transcriptView,
    viewSpec,
    splitPaneLiveMessages,
    liveTranscriptBaselineRef,
    splitPaneRunningKeys,
    badgeForWindow,
    watchedCoordinator,
    reportWindowActivity,
    composerSendState,
    hasLiveText,
    composerActivitySessionKey,
    focusSplitPane,
    splitPaneActions,
    stickyHeaders,
    lightweightWindows,
    noteTranscriptLinkPress,
    openTranscriptLinkAt,
    openCardAsyncQuestions,
    floatGestureHandlers,
    sessionDragHandlers,
    splitPaneShouldYield,
    sessionDragImplRef,
    activateWindowTab,
    windowKeyTitle,
    closeWindowTab,
    setSurfacePanelExpanded,
    surfacePanelAtBottom,
    setSurfacePanelRows,
    surfacePanelExpanded,
    effectiveSurfacePanelRows,
    surfacePanelMaxRows,
    setSurfacePanelWidth,
    effectiveSurfacePanelWidth,
    surfacePanelMaxWidth,
    tabSelectRef,
    tabWidth,
    visibleTabSessions,
    pinnedRowCount,
    popoverTabs,
  })
  const { renderSplitPane, renderWindowTabs, resizeSurfacePanelBy } = renderSurfaceLayerGroup

  useLayoutEffect(() =>
    runComposerDraftPersistEffect({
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
    }),
  )

  // One surface's content, for the side panel or a window in the layout.
  // `slot` is the window id when the surface is a window: its key handler and
  // capture are then that window's own, not the side panel's.
  const renderSurfaceBodyInner = (
    kind: WindowSurfaceKind,
    box: { width: number; height: number },
    close: () => void,
    focused: boolean,
    slot?: WindowSurfaceId,
    panelCwd?: string,
  ) =>
    kind === 'engineering-inspector' ? (
      <EngineeringInspectorWindow width={box.width} height={box.height} />
    ) : (
      runRenderSurfaceBodyInner(
        {
          windowSurfaceMeta,
          gitRepoCwd,
          popoverTabs,
          focusReaderFromSplit,
          windowSurfaceKeysRef,
          windowSurfaceCaptureRef,
          pluginSessionFor,
          pluginSelectedDetail,
          pluginLiveTranscript,
          pluginOpenRequests: pluginOpenRequestsCell.get(),
          density,
          showToolCalls,
          splitPaneShouldYield,
          gitSessionId,
          windowPluginServices,
          fileHistoryServices,
          pluginServicesFor,
          handoffBriefSyntaxStyle,
          fileHistoryPath,
          editorInitialPath: editorInitialPathCell.get(),
          editorInitialLine: editorInitialLineCell.get(),
          theme,
          composerAccentColor,
          surfacePluginKeyRef,
          surfacePluginCaptureChange,
          runCommandForPlugin,
          readPanelMessages,
          composerLiveTodos: composerLiveTodosCell.get(),
          selectedSession,
          visibleTranscriptCards,
          jumpToTranscriptIndex,
          attentionItems: attentionItemsCell.get(),
          attentionRespondingId: attentionRespondingIdCell.get(),
          respondToAttentionItem,
          openAttentionSession,
          dismissAttentionItem,
          showNotice,
          sessionDetail,
          pinnedSessionOf,
          bookmarkKeys: bookmarkKeysCell.get(),
          renderer,
          appendDiffCommentPromptToComposer,
        },
        kind,
        box,
        close,
        focused,
        slot,
        panelCwd,
      )
    )

  // A single popover kind keeps the root's state namespace, so its window and its
  // full-screen form are one view (the editor's buffers survive either move).
  const renderSurfaceBody = (
    kind: WindowSurfaceKind,
    box: { width: number; height: number },
    close: () => void,
    focused: boolean,
    slot?: WindowSurfaceId,
    panelId?: string,
    panelCwd?: string,
  ) => (
    <WorkspaceViewContext.Provider
      key={`${kind}:${slot ?? panelId ?? 'panel'}`}
      value={isPopoverWindowKind(kind) && POPOVER_WINDOWS[kind].single ? 'root' : surfaceViewNamespace(kind, slot, panelId)}
    >
      {renderSurfaceBodyInner(kind, box, close, focused, slot, panelCwd)}
    </WorkspaceViewContext.Provider>
  )

  // The popover tab in the reader's place, reached by readerFrameNode through a
  // ref: that function is declared before renderSurfaceBody exists.
  popoverTabFrameRef.current = () => {
    if (!shownPopoverTab) return null
    // A popover tab in the reader's place: the reader stays mounted, hidden.
    const kind = surfaceKindOf(shownPopoverTab)
    const tabWidthCells = Math.max(1, windowZoom === 'reader' ? readerAreaWidth : fittedWindows.reader.width)
    const tabHeightCells = Math.max(1, windowZoom === 'reader' ? windowAreaHeight : fittedWindows.reader.height)
    return (
      <SectionFrame
        id="popover-tab-frame"
        theme={theme}
        flexGrow={1}
        width={tabWidthCells}
        height={tabHeightCells}
        flexShrink={0}
        flexDirection="column"
        border
        borderStyle="single"
        borderColor={popoverTabFocused ? theme.cyan : theme.border}
        focused={popoverTabFocused}
        backgroundColor={theme.surface}
        title={` ${windowSurfaceTitle(shownPopoverTab)} `}
        titleColor={popoverTabFocused ? theme.cyan : theme.dim}
        onMouseDrag={(event) => sessionDragHandlers.move(event)}
        onMouseUp={(event) => sessionDragHandlers.release(event)}
        onMouseDown={(event) => {
          if (event.button === 2) {
            event.stopPropagation()
            openWindowControlMenu('reader', event)
            return
          }
          if (event.button !== 0) return
          if (splitFocusIndex !== null) focusReaderFromSplit()
          setFocusedPane('messages')
          const frame = rectOf('transcript-reader')
          if (frame && event.y === frame.y) {
            if (isDoubleClick(readerTitleClickRef, event)) toggleWindowZoom(null)
            else sessionDragImplRef.current.pressSurface(shownPopoverTab, -1, event)
          }
        }}
      >
        {/* The reader's title controls: this tab holds the reader's place. */}
        <box id="popover-tab-controls" position="absolute" top={-1} right={1} height={1} flexDirection="row" zIndex={3}>
          <WindowButton id="popover-tab-menu" label=" ≡ " theme={theme} onPress={(point) => openWindowControlMenu('reader', point)} />
          <WindowButton id="popover-tab-layout" label=" ⊞ layout " theme={theme} onPress={splitPaneActions.openLayout} />
          <WindowButton id="popover-tab-fullscreen" label=" ⤢ " theme={theme} onPress={() => toggleWindowZoom(null)} />
          <WindowButton id="popover-tab-close" label=" × " theme={theme} tone="danger" onPress={() => closePopoverTab(shownPopoverTab)} />
        </box>
        <box flexGrow={1} overflow="hidden">
          {renderSurfaceBody(
            kind,
            { width: tabWidthCells - 2, height: tabHeightCells - 2 },
            () => closePopoverTab(shownPopoverTab),
            popoverTabFocused && !composerActive,
            shownPopoverTab,
          )}
        </box>
      </SectionFrame>
    )
  }

  // One element for both placements, so the panel keeps its state when it moves.
  const panelViewSignature = surfacePanel.surfaces.map((entry) => `${entry.id}:${entry.kind}`).join('|')
  useLayoutEffect(() => {
    migratePanelViewState(workspaceContext.runtime, surfacePanel.surfaces, surfacePanel.activeId)
  }, [workspaceContext.runtime, panelViewSignature])
  const surfacePanelElement = runSurfacePanelElement({
    surfacePanelVisible,
    surfacePanel,
    theme,
    surfacePanelAtBottom,
    readerAreaWidth,
    effectiveSurfacePanelWidth,
    surfacePanelExpanded,
    surfacePanelPlacement,
    effectiveSurfacePanelRows,
    surfacePanelHeight,
    surfacePanelFocused,
    gitRepoCwd,
    speakingSubagentIds,
    setSurfacePanel,
    setSurfacePanelFocused,
    toggleSurfacePanelPlacement,
    openSurfaceWindow,
    setSurfacePanelExpanded,
    setSurfacePanelOpen,
    surfacePanelResizeFromRef,
    setSurfacePanelResizing,
    surfacePanelKeyHandlerRef,
    surfacePluginKeyRef,
    renderSurfaceBody,
    resizeSurfacePanelBy,
  })

  const paneResize = usePaneResize({
    blocked: windowControlsBlocked || accessoryModal,
    width: terminalWidth,
    height: terminalHeight,
    theme,
    bindings: {
      sidebar: {
        min: MIN_SIDEBAR_WIDTH,
        max: maxSidebarWidth,
        available: sidebarWidth + readerAreaWidth,
        apply: (value) => setSidebarWidthPreference(value),
        restore: () => setSidebarWidthPreference(sidebarWidthPreference),
        commit: (value) => {
          void writeTuiSidebarWidth(value).catch((error) => setError(String(error)))
        },
      },
      composer: {
        min: embeddedComposer ? CHAT_COMPOSER_MIN_HEIGHT : COMPOSER_MIN_HEIGHT,
        max: Math.floor(height * 0.4),
        available: mainContentHeight + composerDockHeight,
        apply: setManualComposerHeight,
        restore: () => setManualComposerHeight(manualComposerHeight),
      },
      'surface-width': {
        min: SURFACE_PANEL_MIN_WIDTH,
        max: surfacePanelMaxWidth,
        available: effectiveSurfacePanelWidth + readerAreaWidth,
        apply: (value) => {
          setSurfacePanelExpanded(false)
          setSurfacePanelWidth(value)
        },
        restore: () => {
          setSurfacePanelWidth(surfacePanelWidth)
          setSurfacePanelExpanded(surfacePanelExpanded)
        },
      },
      'surface-rows': {
        min: SURFACE_PANEL_MIN_ROWS,
        max: surfacePanelMaxRows,
        available: effectiveSurfacePanelRows + mainContentHeight,
        apply: (value) => {
          setSurfacePanelExpanded(false)
          setSurfacePanelRows(value)
        },
        restore: () => {
          setSurfacePanelRows(surfacePanelRows)
          setSurfacePanelExpanded(surfacePanelExpanded)
        },
      },
      tasks: {
        min: TASK_PANEL_MIN_WIDTH,
        max: maxTaskPanelWidth,
        available: effectiveTaskPanelWidth + readerAreaWidth,
        apply: (value) => {
          setTaskPanelExpanded(false)
          setTaskPanelWidth(value)
        },
        restore: () => {
          setTaskPanelWidth(taskPanelWidth)
          setTaskPanelExpanded(taskPanelExpanded)
        },
      },
      ...(engineeringLayout.active
        ? {
            inspector: {
              min: 32,
              max: Math.max(32, terminalWidth - sidebarWidth - Math.max(48, MIN_READER_WIDTH) - rightPanelsWidth - verticalTabsWidth),
              available: engineeringLayout.inspectorWidth + readerAreaWidth,
              apply: (value: number) => engineeringLayout.setPreferences((previous) => ({ ...previous, inspectorWidth: value })),
              restore: () => engineeringLayout.setPreferences((previous) => ({ ...previous, inspectorWidth: engineeringLayout.preferences.inspectorWidth })),
            },
            drawer: {
              min: 8,
              max: terminalHeight - 20,
              available: terminalHeight - engineeringLayout.headerRows,
              apply: (value: number) => engineeringLayout.setPreferences((previous) => ({ ...previous, drawerRows: value })),
              restore: () => engineeringLayout.setPreferences((previous) => ({ ...previous, drawerRows: engineeringLayout.preferences.drawerRows })),
            },
            files: {
              min: 1,
              max: Math.max(1, engineeringLayout.height - 22),
              available: engineeringLayout.height - 10,
              apply: (value: number) => engineeringLayout.setPreferences((previous) => ({ ...previous, fileListRows: value })),
              restore: () => engineeringLayout.setPreferences((previous) => ({ ...previous, fileListRows: engineeringLayout.preferences.fileListRows })),
            },
          }
        : {}),
    },
  })
  later.paneResize = paneResize

  const modalScrimOpen = useDerived([remoteCoordinatorTargetCell, pluginManagerOpenCell], () =>
    Boolean(
      worktreeModalOpen ||
      worktreeConfirm ||
      (pluginOverlay && getPluginSurface(pluginOverlay).scrim) ||
      teammatesModalOpen ||
      remoteCoordinatorTargetCell.get() ||
      (fileHistoryPath && gitRepoCwd) ||
      windowPickerOpen ||
      pluginManagerOpenCell.get(),
    ),
  )
  // Left like this, a workspace is built again on return (KeptWorkspaces) rather than coming back with a menu open or half a reply.
  workspaceContext.runtime.passing = () =>
    Boolean(
      modalScrimOpen ||
      pluginOverlay ||
      providerMenuOpenCell.get() ||
      themeMenuOpen ||
      transcriptViewMenuOpenCell.get() ||
      commandPaletteOpenCell.get() ||
      exitConfirmOpenCell.get() ||
      newSessionModalOpen ||
      spacesMenuOpenCell.get() ||
      contextMenuCell.get() ||
      windowSwitcherOpenCell.get() ||
      windowBroadcastOpenCell.get() ||
      attentionOpen ||
      modelPickerOpenCell.get() ||
      windowControlMode ||
      sessionDragCell.get() ||
      sessionPressingCell.get() ||
      splitDividerDraggingCell.get() ||
      treeDividerDragCell.get() ||
      searchMode ||
      sessionSearchMode ||
      composerStashOpenCell.get() ||
      composerHistoryOpenCell.get() ||
      splitChordPendingCell.get() ||
      commandChordPendingCell.get() ||
      chordHelpCell.get() ||
      viewDraft ||
      renameDraftCell.get() ||
      reattachedRunning ||
      awaitingPersistedTurn ||
      composerSendState !== 'idle' ||
      liveTranscriptMessages.length,
    )
  // Popovers that take the whole screen from its top row, which the spaces bars must not paint over.
  const fullScreenPopoverOpen = Boolean(pluginOverlay && getPluginSurface(pluginOverlay).fullScreen) || folderPickerForNewSession

  return {
    ...renderSurfaceLayerGroup,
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
    surfacePanelElement,
    paneResize,
    modalScrimOpen,
    fullScreenPopoverOpen,
  } as const
}
