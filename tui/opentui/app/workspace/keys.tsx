/** @jsxImportSource @opentui/react */
// The root key handler, chords and their help, and the command palette.
import { useRef, useEffect, useMemo } from 'react'
import { useKeyboard } from '@opentui/react'
import { type ChordKeyEvent, type ChordMap, type ChordHelpRow, chordKeyEvent, SPLIT_CHORD_MAP } from '../../chordHelp'
import { inspectable } from '../../inspection'
import { registerRootKeyDispatch, pressKeysLater } from '../../mouseKeys'
import { useStableEvent } from '../../useStableEvent'
import { useCellEffect } from '../../cell'
import { viewMenuItemKey } from '../overlays/TranscriptViewMenuOverlay'
import { shortcutGuide } from '../shortcutGuide'
import { runExecuteCommandPalette } from '../actions/commandPalette'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { ComposerSending } from './sending'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginHost } from './pluginCommands'
import type { WindowMoves } from './arrangement'
import type { WindowFocus } from './focus'
import type { Later } from './later'

export type KeyRouting = ReturnType<typeof useKeyRouting>

export function useKeyRouting({
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
  geometry,
  reader,
  views,
  sessionActions,
  creation,
  sending,
  position,
  presentation,
  layouts,
  surfaces,
  pluginCommands,
  arrangement,
  focus,
  later,
}: {
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  transcript: TranscriptModel
  rail: RailModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  views: ViewSettings
  sessionActions: SessionActions
  creation: SessionCreation
  sending: ComposerSending
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  surfaces: SurfaceWindows
  pluginCommands: PluginHost
  arrangement: WindowMoves
  focus: WindowFocus
  later: Later
}) {
  const {
    toggleWorkspaces,
    openSpaces,
    renderer,
    provider,
    density,
    setDensity,
    diffLayout,
    setDiffLayout,
    transcriptView,
    allCustomViews,
    customViewId,
    transcriptWidth,
    setTranscriptWidth,
    focusMode,
    setFocusMode,
    stickyHeaders,
    setStickyHeaders,
    railVisible,
    setRailVisible,
    tabsEnabled,
    setTabsEnabled,
    setTabOrientation,
    setCoordinatorWorkspace,
    coordinatorWorkspaceRunId,
    setCoordinatorWorkspaceRunId,
    setWindowPickerOpen,
    setWindowSwitcherOpen,
    setWindowBroadcastOpen,
    shownPopoverTab,
    engineeringLayout,
    splitChordPendingCell,
    setSplitChordPending,
    chordHelpCell,
    setChordHelp,
    commandChordPendingCell,
    setCommandChordPending,
  } = shell
  const { setShowToolCalls, sidebarSort, sidebarView, setSidebarView, setTaskPanelExpanded } = selection
  const {
    setError,
    focusedPane,
    setFocusedPane,
    commandPalette,
    setPluginManagerOpen,
    setAttentionOpen,
    setWorktreeModalOpen,
    setWorktreeDraft,
    selectedWorktreeTaskCell,
    setWorktreeConfirm,
    setFleetStripEnabled,
    setFleetPage,
    setTaskPanelOpen,
    setTaskPanelTab,
    setSearchMode,
    setSessionSearchMode,
    fleetStripEnabled,
    setRenameSessionKey,
    setRenameDraft,
    setComposerActive,
    setComposerHidden,
    composerAgentOptionsCell,
    setComposerEnableWorkflow,
    tuiCodexModeByKeyCell,
    setCodexCollaborationMode,
    setTuiCopilotMode,
    setTuiOpenCodeAgent,
    setThinkingMode,
    loader,
    sessionDetailMtimeRef,
  } = interaction
  const { effectiveFocus, selectedSession } = lifecycle
  const { selectedSessionTarget, composerTargetSession, fleetPageCount } = attention
  const { jumpToTranscriptIndex } = transcript
  const {
    toggleLiftAcrossSpaces,
    toggleHideScratch,
    toggleShowSettled,
    railSectionsOn,
    cycleRailSection,
    toggleSidebarSort,
    searchMatchesCell,
    gitRepoCwd,
    moveCoordinatorSelection,
  } = rail
  const { focusedWindowItem } = geometry
  const {
    activeStripIndex,
    tabStripLength,
    refreshSessions,
    refreshSelectedSessionDetail,
    jumpToTranscriptTail,
    jumpToUnreadBoundary,
    jumpToResumeMarker,
    moveSelection,
    moveCursor,
    moveAgentToolCursor,
    moveViewport,
    jumpToMatchingCard,
    jumpToSearchMatch,
    toggleExpansion,
    openProviderMenu,
    openThemeMenu,
  } = reader
  const {
    viewMenuItems,
    openTranscriptViewMenu,
    chooseTranscriptView,
    chooseCustomView,
    openViewStudio,
    toggleLightweightWindows,
    requestExit,
    openModelPicker,
    setFastMode,
    closeCommandPalette,
  } = views
  const { closeSessionTab, cycleClaudeComposerPermissionMode, jumpToNextAttention, openSelectedTranscriptInPager } = sessionActions
  const { openNewSessionModal, openNewScratchSession, stopActiveCoordinatedRun, cleanupCompletedCoordinatedRunWorktrees } = creation
  const { openComposerTargetMenu } = sending
  const { resizeSidebar, resizeTaskPanel, showNotice, toggleSelectedSessionSettled } = position
  const {
    openSelectedAsyncQuestionsOrFold,
    toggleSurfacePanelPlacement,
    showToggleOutcome,
    toggleFullscreenMode,
    openComposerWindow,
    toggleComposerHidden,
    pasteSystemClipboardToComposer,
    stashComposerPrompt,
    popComposerStash,
    openComposerStashList,
    copySelectedMessage,
    replySelectedMessage,
    toggleBookmarkForCursor,
    jumpToBookmark,
    copyCliCommand,
    checkpointWindowLayout,
  } = presentation
  const { undoWindowLayout, redoWindowLayout, reopenClosedWindow, addSplitPane, closeSplitPane } = layouts
  const { openSurfaceWindow, openPopoverWindow, surfaceToTab, closePopoverTab, selectStripIndex } = surfaces
  const { runPluginCommand, sessionPr, toggleVelocityScroll } = pluginCommands
  const { toggleFloatingFocused, floatNewShell, toggleSplitPanes, rotateSplitOrientation } = arrangement
  const { resizeSplitReader, focusReaderFromSplit, cycleSplitFocus, tabFromRail, cycleSplitPaneSession, jumpToNextWindowAttention } = focus

  // ⌃B/⌃K help as a palette: running an entry types its chord. A chord already
  // pending (the self-revealed panel) takes the key now; otherwise the prefix is
  // armed and the key follows once that state has rendered.
  const rootKeyHandlerRef = useRef<((key: Parameters<Parameters<typeof useKeyboard>[0]>[0]) => void) | null>(null)
  const pendingChordKeyRef = useRef<ChordKeyEvent | null>(null)
  const dispatchChordKey = (event: ChordKeyEvent) => {
    rootKeyHandlerRef.current?.({ ...event, eventType: 'press', preventDefault() {}, stopPropagation() {} } as never)
  }
  // Clicks on hint keys, numbered tabs and menu rows are keystrokes. A synthetic
  // key takes the path a typed one does: the root's handler first, then —
  // unless it was handled — the focused renderable (the composer's textarea, a
  // search input), so a clicked "⏎ send" sends.
  useEffect(() => {
    registerRootKeyDispatch((event) => {
      let prevented = false
      const key = {
        ...event,
        eventType: 'press',
        raw: event.sequence,
        number: false,
        source: 'raw',
        get defaultPrevented() {
          return prevented
        },
        get propagationStopped() {
          return prevented
        },
        preventDefault() {
          prevented = true
        },
        stopPropagation() {
          prevented = true
        },
      }
      rootKeyHandlerRef.current?.(key as never)
      if (prevented) return
      const focused = (renderer as unknown as { currentFocusedRenderable?: { handleKeyPress?: (key: unknown) => boolean } | null }).currentFocusedRenderable
      focused?.handleKeyPress?.(key)
    })
    return () => registerRootKeyDispatch(null)
  }, [renderer])
  const runChordHelpRow = useStableEvent((map: ChordMap, row: ChordHelpRow) => {
    const splitChordPending = splitChordPendingCell.get(),
      commandChordPending = commandChordPendingCell.get()
    const event = row.keys ? chordKeyEvent(row.keys) : null
    const split = map === SPLIT_CHORD_MAP
    setChordHelp(null)
    if (!event) {
      setSplitChordPending(false)
      setCommandChordPending(false)
      return
    }
    if (split ? splitChordPending : commandChordPending) {
      dispatchChordKey(event)
      return
    }
    pendingChordKeyRef.current = event
    if (split) {
      setCommandChordPending(false)
      setSplitChordPending(true)
    } else {
      setSplitChordPending(false)
      setCommandChordPending(true)
    }
  })
  useCellEffect([splitChordPendingCell, commandChordPendingCell], () => {
    const splitChordPending = splitChordPendingCell.get(),
      commandChordPending = commandChordPendingCell.get()
    const event = pendingChordKeyRef.current
    if (!event || !(splitChordPending || commandChordPending)) return
    pendingChordKeyRef.current = null
    dispatchChordKey(event)
  })
  const selectChordHelpIndex = useStableEvent((index: number) => setChordHelp((current) => (current ? { ...current, index } : current)))
  const runChordHelpFromMouse = useStableEvent((row: ChordHelpRow) => {
    const chordHelp = chordHelpCell.get()
    if (chordHelp) runChordHelpRow(chordHelp.map, row)
  })
  const closeChordHelpFromMouse = useStableEvent(() => {
    setChordHelp(null)
    setSplitChordPending(false)
    setCommandChordPending(false)
  })
  const chordHelpMouse = useMemo(
    () => ({ select: selectChordHelpIndex, run: runChordHelpFromMouse, close: closeChordHelpFromMouse }),
    [selectChordHelpIndex, runChordHelpFromMouse, closeChordHelpFromMouse],
  )
  // Mouse on the palette: hover selects, a click runs, a press outside closes.
  const selectPaletteIndex = useStableEvent((index: number) => commandPalette.set((state) => ({ ...state, index })))
  const toggleGuide = useStableEvent((fresh = false) => {
    const current = commandPalette.get()
    if (!fresh && current.guide) {
      commandPalette.set({ query: current.query, index: 0 })
      return
    }
    const pane = shell.splitFocusIndex === null ? transcript.selectedWindowHandleRef.current?.() : shell.splitPaneHandlesRef.current.get(shell.splitFocusIndex)
    const card = pane?.getCursorCard()
    const guide = shortcutGuide(views.availablePaletteCommands, {
      effectiveFocus,
      sidebarView,
      composerActive: interaction.composerActive,
      provider: attention.composerProvider,
      inspectable: !!card && inspectable(card),
      matches: searchMatchesCell.get().length > 0,
      diff: !!pane?.visibleDiff?.(),
      paging: attention.fleetStripVisible && fleetPageCount > 1,
      tabs: reader.showTabs,
      rail: lifecycle.showRail,
      panel: selection.surfacePanelFocused,
      tasks: interaction.taskPanelOpen,
      split: shell.splitFocusIndex !== null,
    })
    commandPalette.set({ query: fresh ? '' : current.query, index: 0, guide })
    interaction.setCommandPaletteOpen(true)
  })
  const runPaletteCommand = useStableEvent((id: string) => executeCommandPalette(id))
  const closePaletteFromMouse = useStableEvent(() => closeCommandPalette())
  const commandPaletteMouse = useMemo(
    () => ({ select: selectPaletteIndex, run: runPaletteCommand, close: closePaletteFromMouse, toggleGuide }),
    [selectPaletteIndex, runPaletteCommand, closePaletteFromMouse, toggleGuide],
  )
  const executeCommandPalette = useStableEvent((id: string) => {
    const tuiCodexModeByKey = tuiCodexModeByKeyCell.get()
    const composerAgentOptions = composerAgentOptionsCell.get(),
      searchMatches = searchMatchesCell.get()
    const selectedWorktreeTask = selectedWorktreeTaskCell.get()
    if (id === 'inspect-current') {
      closeCommandPalette()
      pressKeysLater(['⇧I'])
      return
    }
    if (id === 'engineering-view') {
      closeCommandPalette()
      chooseTranscriptView('engineering')
      return
    }
    if (id === 'view-studio-new') {
      closeCommandPalette()
      openViewStudio(null, false)
      return
    }
    if (id === 'view-studio-edit') {
      closeCommandPalette()
      openViewStudio(null, true)
      return
    }
    if (id === 'view-studio-clone') {
      closeCommandPalette()
      openViewStudio(viewMenuItems.find((item) => item.key === viewMenuItemKey(transcriptView, customViewId)) ?? null, false)
      return
    }
    if (id.startsWith('view:')) {
      closeCommandPalette()
      const view = allCustomViews.find((candidate) => `view:${candidate.id}` === id)
      if (view) chooseCustomView(view)
      return
    }
    return runExecuteCommandPalette(
      {
        isolatedView: engineeringLayout.active,
        surfaceToTab,
        openComposerTargetMenu,
        focusedWindowItem,
        composerTargetSession,
        closeCommandPalette,
        openShortcutGuide: () => toggleGuide(true),
        openPopoverWindow,
        runPrNextStep: sessionPr.runNextStep,
        togglePrWatch: sessionPr.toggleWatch,
        runPluginCommand,
        selectedSession,
        openNewSessionModal,
        openNewScratchSession,
        openProviderMenu,
        setAttentionOpen,
        jumpToNextAttention,
        setFocusedPane,
        setSessionSearchMode,
        setWorktreeDraft,
        setWorktreeModalOpen,
        selectedWorktreeTask,
        setWorktreeConfirm,
        showNotice,
        toggleSurfacePanelPlacement,
        setWindowPickerOpen,
        sessionDetailMtimeRef,
        loader,
        openSurfaceWindow,
        gitRepoCwd,
        toggleFloatingFocused,
        floatNewShell,
        openSelectedTranscriptInPager,
        cleanupCompletedCoordinatedRunWorktrees,
        stopActiveCoordinatedRun,
        fleetStripEnabled,
        setFleetStripEnabled,
        showToggleOutcome,
        fleetPageCount,
        setFleetPage,
        openThemeMenu,
        toggleLightweightWindows,
        stickyHeaders,
        setStickyHeaders,
        setError,
        density,
        setDensity,
        diffLayout,
        setDiffLayout,
        railVisible,
        setRailVisible,
        focusedPane,
        resizeSidebar,
        focusMode,
        setFocusMode,
        toggleFullscreenMode,
        setShowToolCalls,
        toggleVelocityScroll,
        composerAgentOptions,
        setTuiOpenCodeAgent,
        setTuiCopilotMode,
        tuiCodexModeByKey,
        setCodexCollaborationMode,
        cycleClaudeComposerPermissionMode,
        openModelPicker,
        openTranscriptViewMenu,
        transcriptWidth,
        setTranscriptWidth,
        effectiveFocus,
        sidebarView,
        moveCoordinatorSelection,
        moveSelection,
        moveAgentToolCursor,
        moveCursor,
        jumpToTranscriptIndex,
        jumpToTranscriptTail,
        moveViewport,
        tabFromRail,
        jumpToUnreadBoundary,
        jumpToResumeMarker,
        setSearchMode,
        searchMatches,
        jumpToSearchMatch,
        jumpToMatchingCard,
        toggleExpansion,
        openSelectedAsyncQuestionsOrFold,
        copySelectedMessage,
        replySelectedMessage,
        toggleBookmarkForCursor,
        jumpToBookmark,
        setTaskPanelOpen,
        setTaskPanelTab,
        setTaskPanelExpanded,
        resizeTaskPanel,
        setTabOrientation,
        setTabsEnabled,
        tabsEnabled,
        addSplitPane,
        rotateSplitOrientation,
        resizeSplitReader,
        jumpToNextWindowAttention,
        enterWindowControls: later.enterWindowControls,
        openWindowControlMenu: later.openWindowControlMenu,
        focusedControlKey: later.focusedControlKey,
        setRecentWindowsOnly: later.setRecentWindowsOnly,
        setWindowSwitcherOpen,
        setWindowBroadcastOpen,
        coordinatorWorkspaceRunId,
        checkpointWindowLayout,
        setCoordinatorWorkspace,
        setCoordinatorWorkspaceRunId,
        toggleWorkspaces,
        openSpaces,
        redoWindowLayout,
        reopenClosedWindow,
        openRecentWindows: later.openRecentWindows,
        focusPreviousWindow: later.focusPreviousWindow,
        undoWindowLayout,
        setChordHelp,
        closeSplitPane,
        toggleSplitPanes,
        cycleSplitFocus,
        focusReaderFromSplit,
        cycleSplitPaneSession,
        selectStripIndex,
        activeStripIndex,
        tabStripLength,
        shownPopoverTab,
        closePopoverTab,
        closeSessionTab,
        setComposerHidden,
        setComposerActive,
        openComposerWindow,
        pasteSystemClipboardToComposer,
        toggleComposerHidden,
        stashComposerPrompt,
        popComposerStash,
        openComposerStashList,
        setThinkingMode,
        setComposerEnableWorkflow,
        setFastMode,
        setPluginManagerOpen,
        setRenameSessionKey,
        setRenameDraft,
        copyCliCommand,
        toggleSidebarSort,
        sidebarSort,
        toggleHideScratch,
        toggleLiftAcrossSpaces,
        toggleSelectedSessionSettled,
        toggleShowSettled,
        setSidebarView: railSectionsOn ? cycleRailSection : setSidebarView,
        refreshSessions,
        provider,
        selectedSessionTarget,
        refreshSelectedSessionDetail,
        requestExit,
      },
      id,
    )
  })
  later.executeCommandPalette = executeCommandPalette

  return {
    rootKeyHandlerRef,
    runChordHelpRow,
    chordHelpMouse,
    runPaletteCommand,
    commandPaletteMouse,
    executeCommandPalette,
  } as const
}
