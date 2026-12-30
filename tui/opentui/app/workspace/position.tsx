/** @jsxImportSource @opentui/react */
// Keeping the reader's place: loading, cursor, search, bookmarks and what is saved of it.
import { useEffect, useLayoutEffect } from 'react'
import {
  runSessionDetailLoadEffect,
  runOverlaySettleEffect,
  runDetailRefreshIntervalEffect,
  runTranscriptCursorEffect,
  runExpansionResetEffect,
  runTranscriptScrollSyncEffect,
  runOptionsEffect,
} from '../effects/session'
import { noteTuiNavLatency } from '../../metricsLogger'
import { runDraftRestoreEffect, runComposerPreferredTargetEffect } from '../effects/composer'
import { sessionKey } from '../sessionList'
import { SESSION_REFRESH_MS } from '../timing'
import { useStableEvent } from '../../useStableEvent'
import { keepEmpty, sameKeys } from '../collections'
import { readTuiSessionBookmarkIds } from '../../../../lib/tui/service'
import type { Session } from '../../../../lib/types'
import { runPersistReaderState } from '../actions/sessionData'
import { useDerivedCell, useCellEffect } from '../../cell'
import { clamp } from '../util'
import { CHORD_PENDING_TIMEOUT_MS, SPLIT_CHORD_MAP, COMMAND_CHORD_MAP, CHORD_HELP_REVEAL_MS } from '../../chordHelp'
import { FULLSCREEN_PANE_INDEX, FLOATING_PANE_INDEX } from '../layoutConstants'
import { runSplitPinnedFillEffect, runOpenTabsOrderEffect } from '../effects/windows'
import type { ProtocolRunSnapshot } from '../../../../lib/agentProtocol'
import { planCoordinatorWorkspace } from '../../coordinatorWorkspace'
import { tabPaintWidth } from '../../tabStrip'
import { useFooterSegmentsGroup } from '../slices/footerSegments'
import { registerTurnSummaryOpener } from '../transcriptStyle'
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
import type { SidebarRows } from './sidebarRows'
import type { Later } from './later'

export type ReaderPosition = ReturnType<typeof useReaderPosition>

export function useReaderPosition({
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
  sidebarRows,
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
  sidebarRows: SidebarRows
  later: Later
}) {
  const { selectedSessionKey, composerPaneTargetKey } = props
  const {
    workspaceId,
    readWorkspaceDraft,
    writeWorkspaceDraft,
    readWorkspaceDraftParts,
    writeWorkspaceDraftParts,
    renderer,
    provider,
    density,
    pendingTranscriptDiffPrompt,
    setPendingTranscriptDiffPrompt,
    isScrollbackView,
    isStreamView,
    viewSpec,
    scrollbackExpandedCell,
    setScrollbackExpanded,
    embeddedComposer,
    fullscreenMode,
    splitPaneCount,
    setSplitPaneCount,
    splitPinnedKeys,
    setSplitPinnedKeys,
    watchedRosterRef,
    watchedCoordinator,
    engineeringLayout,
    width,
    parkedWindowKeysRef,
    windowAreaRef,
    windowOverflowRef,
    splitChordPendingCell,
    setSplitChordPending,
    setChordHelp,
    commandChordPendingCell,
    setCommandChordPending,
    splitFocusIndex,
    setSplitFocusIndex,
    composerPreferredTargetKey,
    setComposerPreferredTargetKey,
    composerPreparingTargetKey,
  } = shell
  const {
    showSettled,
    pendingInboxEditsRef,
    sidebarView,
    setSidebarWidthPreference,
    taskPanelWidth,
    setTaskPanelWidth,
    setTaskPanelExpanded,
    sessions,
    setSessions,
    showToolCalls,
    tabDisplay,
    setSelectedSessionKey,
    browsedSessionOpenedRef,
    sessionDetail,
    setSessionDetail,
  } = selection
  const {
    loadingSessions,
    setLoadingDetail,
    setError,
    newSessionModalOpen,
    setPluginOverlay,
    worktreeModalOpen,
    setCheckpointFocusPrompt,
    taskPanelOpen,
    setSearchMode,
    setSearchQuery,
    searchMatchIndexCell,
    setSearchMatchIndex,
    cursorRuntime,
    readTranscriptCursorKey,
    setTranscriptCursorKey,
    expandedCardKeys,
    setExpandedCardKeys,
    collapsedCardKeys,
    setCollapsedCardKeys,
    setBookmarkKeys,
    pendingBookmarkCursorRef,
    followTail,
    setFollowTail,
    setPendingNewCount,
    setUnreadBoundaryKey,
    setResumeMarkerKey,
    bootstrapped,
    restoredReaderStateRef,
    composerActive,
    setComposerDraft,
    composerDraftStorageKeyRef,
    setComposerLiveTodos,
    setComposerMentionAttachments,
    composerPromptParts,
    setComposerPromptParts,
    composerPromptPartsRef,
    composerQueueDurableCell,
    steeredSendNoticeCell,
    openTabSessions,
    setOpenTabSessions,
    sidebarScrollRef,
    setMeasuredWindowAreaHeight,
    tabReaderPositionsRef,
    tabSelectRef,
    syncingTabSelectionRef,
    providerSwitchRef,
    readerStateWriteTimeoutRef,
    readerStatePersistSignatureRef,
    expandedKeysRevisionRef,
    collapsedKeysRevisionRef,
    previousTranscriptRef,
    loader,
    sessionDetailCacheRef,
    composerTextareaRef,
    liveTranscriptBaselineRef,
    awaitingPersistedTurnRef,
    foregroundLoadInFlightRef,
    pendingForegroundLoadRef,
    navSelectStartRef,
    navPaintedKeyRef,
    navDetailSetAtRef,
    sessionDetailMtimeRef,
    selectedSessionKeyRef,
    densityRef,
    showToolCallsRef,
    composerActiveRef,
    composerDraftRef,
    searchModeRef,
    sessionSearchModeRef,
  } = interaction
  const { theme, effectiveFocus, sessionsByKeyRef, selectedSession, selectedSessionIdentity } = lifecycle
  const {
    selectedSessionTarget,
    transcriptSession,
    committedSessionKey,
    composerTargetSession,
    composerTargetSessionIdentity,
    activeQueuedComposerSends,
    sentHistoryCell,
    composerAutoTargetingRunning,
    attentionNeedsInputCount,
    composerConfig,
  } = attention
  const { transcriptCards, visibleTranscriptCards, transcriptIndexByKey } = transcript
  const { searchMatchesCell, readCursorIndex, gitRepoCwd, sidebarEntriesCell, sidebarSessionEntriesRef, selectedSidebarEntryIndexCell } = rail
  const {
    restoreComposerPromptPartExtmarks,
    appendDiffCommentPromptToComposer,
    visibleComposerSending,
    visibleAwaitingPersistedTurn,
    visibleLiveText,
    visibleComposerErrorCell,
    turnRunningForComposer,
    composerKeysTargetTurn,
    statusBarInDock,
    maxTaskPanelWidth,
    maxSidebarWidth,
    sidebarWidth,
    previewWindowRef,
  } = composer
  const { treeGeometry, visibleSplitPaneCount, floatingKey, composerDockTextareaWidth } = geometry
  const {
    showHorizontalTabs,
    pinnedRowCount,
    runningTabKeys,
    tabWidth,
    tabOptions,
    activeStripIndex,
    refreshSessions,
    refreshSelectedSessionDetail,
    prefetchSessionDetail,
  } = reader
  const { revealSidebarRow } = sidebarRows

  useEffect(() => {
    if (!bootstrapped || !selectedSessionTarget || selectedSession?.isPending) return
    return loader.retainReader(selectedSessionTarget, density, showToolCalls)
  }, [bootstrapped, loader, selectedSessionTarget, selectedSession?.isPending, density, showToolCalls])

  useEffect(
    () =>
      runSessionDetailLoadEffect({
        bootstrapped,
        selectedSessionTarget,
        selectedSession,
        setSessionDetail,
        setLoadingDetail,
        setError,
        navSelectStartRef,
        sessionsByKeyRef,
        loader,
        densityRef,
        showToolCallsRef,
        sessionDetailMtimeRef,
        sessionDetailCacheRef,
        awaitingPersistedTurnRef,
        liveTranscriptBaselineRef,
        refreshSelectedSessionDetail,
        browsedSessionOpenedRef,
      }),
    [bootstrapped, loader, refreshSelectedSessionDetail, selectedSession?.isPending, selectedSessionIdentity, selectedSessionTarget],
  )

  // Close the nav-latency sample: this effect runs after the commit that put the
  // newly-selected session's transcript on screen, so it measures what the user
  // feels — keypress to new transcript visible.
  useEffect(() => {
    const pending = navSelectStartRef.current
    if (!pending || pending.key !== committedSessionKey) return
    if (navPaintedKeyRef.current === committedSessionKey) return
    navPaintedKeyRef.current = committedSessionKey
    navSelectStartRef.current = null
    const now = performance.now()
    const detailSet = navDetailSetAtRef.current
    if (detailSet?.key === committedSessionKey) noteTuiNavLatency('detail-to-paint', now - detailSet.at)
    noteTuiNavLatency('select-to-paint', now - pending.at)
  }, [committedSessionKey, sessionDetail])

  // Neighbour prefetch: once a session settles (committedSessionKey catches up
  // to the selection), warm the threading worker for the sessions around it in
  // sidebar order — nearest first, alternating below/above — so scrubbing one
  // step in either direction reads from warm worker caches instead of paying
  // the first-visit read, threading and formatting in full. Keyed on the
  // SETTLED key so it never fires mid-scrub, and
  // each step re-checks that no real open is (or is about to be) running —
  // the threading worker is serial, so a prefetch posted ahead of a real open
  // would delay it.
  useEffect(
    () =>
      runOverlaySettleEffect({
        bootstrapped,
        committedSessionKey,
        sidebarSessionEntriesRef,
        foregroundLoadInFlightRef,
        pendingForegroundLoadRef,
        selectedSessionKeyRef,
        prefetchSessionDetail,
      }),
    [bootstrapped, committedSessionKey, prefetchSessionDetail],
  )

  // Clear stale live todos on session switch
  useEffect(() => {
    setComposerLiveTodos((current) => (current.length === 0 ? current : []))
  }, [selectedSessionIdentity])

  // Drafts follow the effective send target, not merely the primary reader.
  // A pane-targeted composer must never inherit or clear another session's
  // draft just because that session remains selected behind the overlay.
  useEffect(
    () =>
      runDraftRestoreEffect({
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
      }),
    [composerTargetSessionIdentity],
  )

  useEffect(() => {
    if (!pendingTranscriptDiffPrompt || composerTargetSessionIdentity !== pendingTranscriptDiffPrompt.target) return
    appendDiffCommentPromptToComposer(pendingTranscriptDiffPrompt.prompt)
    setPendingTranscriptDiffPrompt(null)
  }, [pendingTranscriptDiffPrompt, composerTargetSessionIdentity])

  // Persist the placeholder content with the draft whenever it changes.
  useEffect(() => {
    const key = composerDraftStorageKeyRef.current
    if (key) writeWorkspaceDraftParts(key, composerPromptParts)
  }, [composerPromptParts])

  useEffect(() => {
    if (selectedSession || sessions.length === 0) return
    // A closed reader leaves no selected session but keeps its key as the rail's cursor. Replacing
    // that key here overrode the focus-follow selection made in the same commit, and the closed
    // session was put straight back on screen; only a key that names no session needs a fallback.
    if (selectedSessionKey && sessions.some((session) => sessionKey(session) === selectedSessionKey)) return
    setSelectedSessionKey(sessionKey(sessions[0]))
  }, [selectedSession, selectedSessionKey, sessions])

  useEffect(() => {
    if (!bootstrapped) return undefined
    let active = true
    const interval = setInterval(() => {
      if (!active || loadingSessions || providerSwitchRef.current) return
      void refreshSessions(provider, true, false, true)
    }, SESSION_REFRESH_MS)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [bootstrapped, loadingSessions, provider, refreshSessions])

  useEffect(
    () =>
      runDetailRefreshIntervalEffect({
        bootstrapped,
        selectedSessionTarget,
        selectedSession,
        providerSwitchRef,
        composerActiveRef,
        composerDraftRef,
        searchModeRef,
        sessionSearchModeRef,
        refreshSelectedSessionDetail,
      }),
    [bootstrapped, refreshSelectedSessionDetail, selectedSession?.isPending, selectedSessionIdentity, selectedSessionTarget],
  )

  useEffect(
    () =>
      runTranscriptCursorEffect({
        committedSessionKey,
        tabReaderPositionsRef,
        setTranscriptCursorKey,
        setExpandedCardKeys,
        setCollapsedCardKeys,
        setFollowTail,
        setPendingNewCount,
        setUnreadBoundaryKey,
        setResumeMarkerKey,
        setSearchMode,
        setScrollbackExpanded,
        setSearchQuery,
        setSearchMatchIndex,
        restoredReaderStateRef,
        applyRestoredReaderState: () => {
          syncTranscriptScroll()
          persistReaderState()
        },
        workspaceId: engineeringLayout.active ? `${workspaceId}:engineering` : workspaceId,
      }),
    [committedSessionKey, engineeringLayout.active],
  )

  useEffect(
    () =>
      runExpansionResetEffect({
        transcriptCards,
        setExpandedCardKeys,
        setCollapsedCardKeys,
      }),
    [transcriptCards],
  )

  const syncTranscriptScroll = useStableEvent(() =>
    runTranscriptScrollSyncEffect({
      transcriptCards,
      previousTranscriptRef,
      committedSessionKey,
      setTranscriptCursorKey,
      setPendingNewCount,
      setUnreadBoundaryKey,
      restoredReaderState: restoredReaderStateRef.current,
      transcriptIndexByKey,
      visibleTranscriptCards,
      setFollowTail,
      setResumeMarkerKey,
      setComposerLiveTodos,
      followTail,
      readCursorIndex,
    }),
  )
  useEffect(() => {
    syncTranscriptScroll()
  }, [followTail, committedSessionKey, transcriptCards, visibleTranscriptCards, transcriptIndexByKey])

  // Load bookmarks for the session whose transcript is actually displayed.
  // Keyed on the committed (debounced) session, not the live selection, so
  // scrubbing doesn't fire a fetch — and a stale resolve doesn't churn
  // bookmarkKeys (a transcriptChildren dep) while an older transcript shows.
  useEffect(() => {
    const target = transcriptSession
    if (!target) {
      setBookmarkKeys(keepEmpty)
      return
    }
    let cancelled = false
    void readTuiSessionBookmarkIds({ sessionId: target.sessionId, provider: target.provider } as Session)
      .then((ids) => {
        if (!cancelled) setBookmarkKeys((current) => (sameKeys(current, ids) ? current : new Set(ids)))
      })
      .catch(() => {
        if (!cancelled) setBookmarkKeys(keepEmpty)
      })
    return () => {
      cancelled = true
    }
  }, [committedSessionKey])

  // Land on a bookmark target once its session transcript has loaded. Runs
  // after the cursor-reconcile effect above, so it wins the final cursor state.
  useEffect(() => {
    const pending = pendingBookmarkCursorRef.current
    if (!pending || pending.sessionKey !== selectedSessionKey) return
    const idx = transcriptIndexByKey.get(pending.uuid)
    if (idx === undefined || idx < 0) return
    pendingBookmarkCursorRef.current = null
    setTranscriptCursorKey(visibleTranscriptCards[idx].key)
    setFollowTail(false)
    setPendingNewCount(0)
    setUnreadBoundaryKey(null)
  }, [selectedSessionKey, visibleTranscriptCards, transcriptIndexByKey])

  // Saves the reader position, debounced. Run when its inputs change, and when
  // the cursor moves (the cursor is not root state, so it is subscribed to).
  const persistReaderState = useStableEvent(() =>
    runPersistReaderState({
      readerStateWriteTimeoutRef,
      selectedSessionKey,
      restoredReaderState: restoredReaderStateRef.current,
      readTranscriptCursorKey,
      followTail,
      expandedKeysRevisionRef,
      collapsedKeysRevisionRef,
      readerStatePersistSignatureRef,
      transcriptCards,
      expandedCardKeys,
      collapsedCardKeys,
      workspaceId: engineeringLayout.active ? `${workspaceId}:engineering` : workspaceId,
      setError,
    }),
  )
  useEffect(() => {
    persistReaderState()
  }, [collapsedCardKeys, expandedCardKeys, followTail, selectedSessionKey, transcriptCards])
  useEffect(() => {
    const unsubscribe = cursorRuntime.subscribe(engineeringLayout.active ? 'engineering:transcriptCursorKey' : 'transcriptCursorKey', persistReaderState)
    return () => {
      unsubscribe()
      if (readerStateWriteTimeoutRef.current) clearTimeout(readerStateWriteTimeoutRef.current)
    }
  }, [cursorRuntime, engineeringLayout.active])

  const activeSearchKeyCell = useDerivedCell(
    [searchMatchesCell, searchMatchIndexCell],
    () => visibleTranscriptCards[searchMatchesCell.get()[searchMatchIndexCell.get()] ?? -1]?.key ?? null,
    [visibleTranscriptCards],
  )
  useCellEffect([searchMatchesCell], () => {
    const searchMatches = searchMatchesCell.get()
    if (searchMatches.length === 0) {
      setSearchMatchIndex(0)
      return
    }
    setSearchMatchIndex((current) => clamp(current, 0, searchMatches.length - 1))
  })

  // Promote the currently-previewed session to a real open tab.
  // We use the full `selectedSession` object so tabs retain provider context
  // even when the user later switches to a different provider.
  const promotePreviewToTab = useStableEvent(() => {
    if (!selectedSession) return
    const key = sessionKey(selectedSession)
    setOpenTabSessions((current) => {
      if (current.some((s) => sessionKey(s) === key)) return current
      return [...current, selectedSession]
    })
  })

  // Entering the composer cancels an outgoing reader chord. A fresh Ctrl+B
  // while editing can still open the workspace switcher or window commands.
  useEffect(() => {
    const splitChordPending = splitChordPendingCell.get(),
      commandChordPending = commandChordPendingCell.get()
    if (!composerActive) return
    if (splitChordPending) setSplitChordPending(false)
    if (commandChordPending) setCommandChordPending(false)
  }, [composerActive])

  // Prefix chords allow time to read the pop-up. A dropped key event (remote
  // shell, terminal multiplexer, focus change) must not leave the next ordinary
  // key trapped as a command indefinitely.
  useCellEffect([commandChordPendingCell, splitChordPendingCell], () => {
    const splitChordPending = splitChordPendingCell.get(),
      commandChordPending = commandChordPendingCell.get()
    if (!splitChordPending && !commandChordPending) return
    const timeout = setTimeout(() => {
      setSplitChordPending(false)
      setCommandChordPending(false)
    }, CHORD_PENDING_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  })

  // Hesitate on a prefix and its keys appear on their own — the behaviour
  // which-key is named for, and the only part of the help that reaches someone
  // who does not already know `?` exists. It closes with the chord, so pressing
  // the key you were reaching for resolves the chord and takes the panel with
  // it; a self-revealed panel never consumes that key (see the dismiss branch).
  useCellEffect([commandChordPendingCell, splitChordPendingCell], () => {
    const splitChordPending = splitChordPendingCell.get(),
      commandChordPending = commandChordPendingCell.get()
    const pending = splitChordPending ? SPLIT_CHORD_MAP : commandChordPending ? COMMAND_CHORD_MAP : null
    if (!pending) {
      setChordHelp((current) => (current && !current.dismissOnKey ? null : current))
      return
    }
    const timeout = setTimeout(() => {
      // An overlay the user opened deliberately is left alone: it is already
      // showing what they asked for, and replacing it would reset its state.
      setChordHelp((current) => (current ? current : { map: pending, dismissOnKey: false }))
    }, CHORD_HELP_REVEAL_MS)
    return () => clearTimeout(timeout)
  })

  // Focus can outlive the pane that held it: closing a pane, a narrower
  // terminal, or a closed tab all shrink visibleSplitPaneCount. Opening the
  // composer also hands the keys back — the composer branch runs first, so a
  // pane left "focused" would only be a lie in the frame.
  useEffect(() => {
    if (splitFocusIndex === null) return
    // Leaving full screen hands the keys to the selected session's window.
    if (splitFocusIndex === FULLSCREEN_PANE_INDEX && !fullscreenMode) {
      later.focusReaderFromSplit()
      return
    }
    const floatingFocused = splitFocusIndex === FLOATING_PANE_INDEX && floatingKey !== null
    const fullscreenFocused = splitFocusIndex === FULLSCREEN_PANE_INDEX && fullscreenMode
    if (composerActive || (splitFocusIndex >= visibleSplitPaneCount && !floatingFocused && !fullscreenFocused)) setSplitFocusIndex(null)
  }, [composerActive, floatingKey, splitFocusIndex, visibleSplitPaneCount, fullscreenMode])

  // Track the window area's real height. Reads after every commit (cheap
  // property read) and only setStates when it actually changed, so a resize
  // settles in one extra frame and idle renders don't loop.
  // No dependency list, deliberately: the area moves with the dock, the tab bar
  // and the status rows as well as with the terminal. Yoga lays out on the
  // frame after a commit, so the reading taken at commit can itself be one
  // layout behind; the timer picks up the settled value.
  useLayoutEffect(() => {
    const measure = () => {
      const area = (windowAreaRef.current?.height ?? 0) + (windowOverflowRef.current?.height ?? 0)
      if (area > 0) setMeasuredWindowAreaHeight((current) => (current === area ? current : area))
    }
    // Absolute split frames settle on the renderer's next layout pass;
    // measuring them synchronously feeds the previous geometry back into React.
    if (!treeGeometry) measure()
    const timer = setTimeout(measure, 50)
    return () => clearTimeout(timer)
  })

  useEffect(
    () =>
      runComposerPreferredTargetEffect({
        composerPreferredTargetKey,
        selectedSessionKey,
        composerActive,
        composerPreparingTargetKey,
        newSessionModalOpen,
        worktreeModalOpen,
        setComposerPreferredTargetKey,
      }),
    [composerPreparingTargetKey, composerActive, composerPreferredTargetKey, newSessionModalOpen, selectedSessionKey, worktreeModalOpen],
  )

  // Reconcile window pins against the open tabs:
  //   · a pin whose tab was closed is dropped (the previewed session excepted)
  //   · short lists fill from the remaining tabs in tab order
  useEffect(
    () =>
      runSplitPinnedFillEffect({
        splitPaneCount,
        setSplitPinnedKeys,
        parkedWindowKeysRef,
        openTabSessions,
        selectedSessionKey: selectedSessionIdentity,
        previewWindowRef,
      }),
    [openTabSessions, selectedSessionIdentity, splitPaneCount],
  )

  // New participants append once; gates/status polls never reorder or focus.
  // Explicitly closed panes stay closed on subsequent refreshes.
  const updateWatchedRoster = useStableEvent((watchedCoordinator: ProtocolRunSnapshot | null) => {
    if (!watchedCoordinator) {
      watchedRosterRef.current = null
      return
    }
    const previous = watchedRosterRef.current
    if (!previous || previous.runId !== watchedCoordinator.run.id) {
      watchedRosterRef.current = {
        runId: watchedCoordinator.run.id,
        keys: new Set(planCoordinatorWorkspace(watchedCoordinator, sessionsByKeyRef.current).targets.map((target) => target.sessionKey)),
      }
      return
    }
    const readable = planCoordinatorWorkspace(watchedCoordinator, sessionsByKeyRef.current).targets
    const added = readable.filter((target) => !previous.keys.has(target.sessionKey))
    for (const target of readable) previous.keys.add(target.sessionKey)
    const targets = added.filter((target) => target.sessionKey !== selectedSessionKey && !splitPinnedKeys.includes(target.sessionKey))
    if (!targets.length) return
    setOpenTabSessions((current) => {
      const keys = new Set(current.map(sessionKey))
      return [...current, ...targets.filter((target) => !keys.has(target.sessionKey)).map((target) => target.session)]
    })
    setSplitPinnedKeys((current) => [...current, ...targets.map((target) => target.sessionKey)])
    setSplitPaneCount((current) => current + targets.length)
  })
  useEffect(() => {
    updateWatchedRoster(watchedCoordinator)
  }, [watchedCoordinator])

  // Keep open-tab metadata in sync when the current provider's sessions list
  // refreshes (e.g. title updates from polling). Tabs for *other* providers
  // are left untouched — they retain whatever snapshot was captured when the
  // user last visited them.
  useEffect(
    () =>
      runOpenTabsOrderEffect({
        sessions,
        setOpenTabSessions,
      }),
    [sessions],
  )

  // Sync tab-select visual position when active tab changes
  useEffect(() => {
    if (!tabSelectRef.current || activeStripIndex < 0) return
    syncingTabSelectionRef.current = true
    // The strip holds the tabs after the pinned row's.
    try {
      tabSelectRef.current.setSelectedIndex(Math.max(activeStripIndex - pinnedRowCount, 0))
    } finally {
      syncingTabSelectionRef.current = false
    }
  }, [activeStripIndex, showHorizontalTabs, pinnedRowCount])

  // Animate the running tabs' spinner IMPERATIVELY, through the renderable's
  // own setOptions. Driving it from state would re-render the root — and the
  // mounted transcript with it — ten times a second for a one-glyph change;
  // the root's render is the most expensive thing in this app (see the nav
  // perf notes). setOptions keeps the selected index and emits nothing, so
  // this cannot move the active tab.
  //
  // React owns the `options` prop, so a root render repaints the plain names;
  // the next tick puts the frame back. Applying one immediately is what keeps
  // that invisible.
  useEffect(
    () =>
      runOptionsEffect({
        renderer,
        tabSelectRef,
        runningTabKeys,
        tabOptions,
        tabWidth: tabPaintWidth(tabDisplay.tabStyle, tabWidth),
        activity: tabDisplay.tabActivity,
        truncate: tabDisplay.tabTruncate,
      }),
    [runningTabKeys, tabOptions, showHorizontalTabs, tabWidth, tabDisplay.tabStyle, tabDisplay.tabActivity, tabDisplay.tabTruncate],
  )

  useCellEffect([selectedSidebarEntryIndexCell, sidebarEntriesCell], () => {
    const sidebarEntries = sidebarEntriesCell.get(),
      selectedSidebarEntryIndex = selectedSidebarEntryIndexCell.get()
    const entry = sidebarEntries[selectedSidebarEntryIndex]
    if (!entry) return
    const prev = sidebarEntries[selectedSidebarEntryIndex - 1]
    const scrollKey = prev?.type === 'project' ? prev.key : entry.key
    const timer = setTimeout(() => {
      if (revealSidebarRow.current) return revealSidebarRow.current(selectedSidebarEntryIndex, prev?.type === 'project')
      sidebarScrollRef.current?.scrollChildIntoView(`sidebar:${scrollKey}`)
    }, 0)
    return () => clearTimeout(timer)
  })

  // When switching to a filtered/grouped transcript mode the cursor may be on a
  // hidden technical card. Snap it to the last visible card so navigation stays coherent.
  useEffect(() => {
    if (viewSpec.cardFilter !== 'prose' && !isStreamView && viewSpec.toolGrouping !== 'agents') return
    if (visibleTranscriptCards.length === 0) return
    const cursorKey = readTranscriptCursorKey()
    const isVisible = cursorKey ? visibleTranscriptCards.some((c) => c.key === cursorKey) : false
    if (!isVisible) {
      setTranscriptCursorKey(visibleTranscriptCards[visibleTranscriptCards.length - 1].key)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewSpec])
  const footerSegmentsGroup = useFooterSegmentsGroup({
    briefHints: viewSpec.briefHints,
    hintsLeft: viewSpec.stripLayout === 'hints-left',
    composerActive,
    composerKeysTargetTurn,
    effectiveFocus,
    sidebarView,
    isScrollbackView,
    scrollbackExpandedCell,
    commandChordPendingCell,
    theme,
    splitChordPendingCell,
    attentionNeedsInputCount,
    width,
    statusBarInDock,
    composerDockTextareaWidth,
    splitFocusIndex,
    visibleComposerErrorCell,
    activeQueuedComposerSends,
    composerQueueDurableCell,
    visibleAwaitingPersistedTurn,
    embeddedComposer,
    turnRunningForComposer,
    steeredSendNoticeCell,
    visibleComposerSending,
    visibleLiveText,
    composerPaneTargetKey,
    composerTargetSession,
    composerAutoTargetingRunning,
    composerConfig,
    sentHistoryCell,
    sidebarWidth,
    maxSidebarWidth,
    setSidebarWidthPreference,
    setError,
    taskPanelOpen,
    taskPanelWidth,
    maxTaskPanelWidth,
    setTaskPanelExpanded,
    setTaskPanelWidth,
    selectedSession,
    setSessions,
    pendingInboxEditsRef,
    showSettled,
    gitRepoCwd,
    sessionDetail,
    setCheckpointFocusPrompt,
    setPluginOverlay,
  })
  const { openTurnCheckpoint, showNotice } = footerSegmentsGroup
  later.showNotice = showNotice
  useEffect(() => registerTurnSummaryOpener(openTurnCheckpoint), [])

  return {
    ...footerSegmentsGroup,
    activeSearchKeyCell,
    promotePreviewToTab,
  } as const
}
