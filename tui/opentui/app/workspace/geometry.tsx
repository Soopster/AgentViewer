/** @jsxImportSource @opentui/react */
// Where every window goes and how large it is, and which one is focused.
import { usePopoverTakesWindowGroup } from '../slices/popoverTakesWindow'
import { useEffect, useMemo, useRef, useLayoutEffect, useCallback } from 'react'
import { computeResponsiveWindowLayout } from '../../windowLayout'
import {
  SPLIT_PANE_MAX,
  SPLIT_PANE_ARRANGED_MAX,
  SPLIT_PANE_MIN_WIDTH,
  SPLIT_PANE_MIN_ROWS,
  MIN_READER_WIDTH,
  MIN_READER_ROWS,
  FLOATING_PANE_INDEX,
  FULLSCREEN_PANE_INDEX,
} from '../layoutConstants'
import { useStackedPanesVisibleGroup } from '../slices/stackedPanesVisible'
import { useFloatingItemGroup } from '../slices/floatingItem'
import { surfaceWindowKey } from '../../windowOrder'
import { sessionKey } from '../sessionList'
import { useStableEvent } from '../../useStableEvent'
import type { Session } from '../../../../lib/types'
import { runCloseWindowSessionTab } from '../actions/windows'
import { sessionTranscriptUpdatedAt } from '../../sessionRefreshPolicy'
import { adoptPrimaryWindow, reconcileWindowSplitTree, arrangePaneTree } from '../../windowSplitTree'
import { waitingPreview } from '../../previewWindow'
import { DETAIL_OPEN_DELAY_MS } from '../timing'
import type { WindowSurfaceId } from '../SplitTranscriptPane'
import { type WindowSurfaceKind, surfaceKindOf, surfaceTitle } from '../../windowSurfaceNames'
import { type WindowTarget, windowSessionTarget } from '../../windowTargets'
import type { WindowItem } from '../types'
import { observeWindowAttention, windowAttentionBadge } from '../../windowAttention'
import { useDerivedData } from '../../cell'
import { attentionItemNeedsInput } from '../../AttentionInboxPopover'
import { runWindowAttentionEffect } from '../effects/windows'
import { clampFloatingRect } from '../../windowTabs'
import type { ThreadedMessage } from '../../../../lib/threading'
import { groupItemsBySplitPaneKey } from '../../splitPaneState'
import { liveMessageSessionKey } from '../../liveTranscriptState'
import { useSplitPaneRunningKeysGroup } from '../slices/splitPaneRunningKeys'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { TranscriptModel } from './transcript'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { Later } from './later'

export type WindowGeometry = ReturnType<typeof useWindowGeometry>

export function useWindowGeometry({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  transcript,
  rail,
  composer,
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
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey, windowAttention, setWindowAttention } = props
  const {
    setWorkspaceLaunched,
    setWorkspaceHasSession,
    viewContextSidebar,
    viewSpec,
    transcriptWidth,
    embeddedComposer,
    windowPresentation,
    fullscreenMode,
    presentationResolverRef,
    splitPaneCount,
    splitPinnedKeys,
    splitOrientation,
    splitReaderShare,
    splitArrangement,
    windowSplitTree,
    setWindowSplitTree,
    shelvedWindowKeys,
    watchedCoordinator,
    coordinatorBadges,
    windowSurfacePeek,
    windowObservedFocusRef,
    windowSurfaces,
    popoverTabs,
    shownPopoverTab,
    engineeringLayout,
    width,
    height,
    popoverTabHostKey,
    setPopoverTabHostKey,
    windowStacks,
    setWindowStacks,
    floatingWindow,
    setFloatingWindow,
    parkedWindowKeysRef,
    windowSurfaceCaptureRef,
    splitSecondaryShare,
    splitBottomShare,
    splitWeights,
    splitFocusIndex,
    splitPaneHandlesRef,
  } = shell
  const { sessions, runningSessionsCell, setSelectedSessionKey, browsedSessionOpenedRef } = selection
  const {
    setFocusedPane,
    bootstrapped,
    composerActive,
    composerDraft,
    liveTranscriptMessages,
    openTabSessions,
    setOpenTabSessions,
    loader,
    liveTranscriptBaselineRef,
    foregroundLoadInFlightRef,
    navSelectStartRef,
    selectedSessionKeyRef,
    runningSessionsRef,
    densityRef,
    showToolCallsRef,
  } = interaction
  const { showRail, effectiveFocus, sessionsByKeyRef, workspaceReaderSession, selectedSession, hasPrimaryFrame, selectedSessionIdentity } = lifecycle
  const { attentionItemsCell } = attention
  const { selectedWindowHandleRef } = transcript
  const { gitRepoCwd } = rail
  const {
    composerDraftShapeRef,
    composerDraftLines,
    composerPromptIcon,
    surfacePanelOnRight,
    mainContentHeight,
    taskPanelVisible,
    sidebarWidth,
    readerAreaWidth,
    splitPinnedSessions,
    splitAxisStacked,
    windowBudgetHeight,
    pinnedWindowSessions,
    sessionsByKey,
    previewWindowRef,
    orderedWindowKeys,
    windowZoom,
  } = composer

  const { primaryLeaf, legacyReaderSlot, reconciledSplitTree, splitTreeLimits, baseTreeGeometry, treeOverflowRows, popoverHostSlot, resolvedPopoverHostKey } =
    usePopoverTakesWindowGroup({
      hasPrimaryFrame,
      orderedWindowKeys,
      splitOrientation,
      windowSplitTree,
      selectedSessionKey,
      windowZoom,
      readerAreaWidth,
      windowBudgetHeight,
      fullscreenMode,
      popoverTabHostKey,
    })
  later.reconciledSplitTree = reconciledSplitTree
  useEffect(() => {
    if (resolvedPopoverHostKey && popoverTabHostKey !== resolvedPopoverHostKey && !(popoverTabHostKey && orderedWindowKeys.includes(popoverTabHostKey)))
      setPopoverTabHostKey(resolvedPopoverHostKey)
  }, [resolvedPopoverHostKey, popoverTabHostKey, orderedWindowKeys, setPopoverTabHostKey])
  // Windows are numbered in order; a popover tab in a slot of its own is 1,
  // one that took a window has that window's number.
  const windowNumberOffset = primaryLeaf ? 2 : 1
  const treeGeometry = useMemo(() => {
    if (!baseTreeGeometry || popoverHostSlot < 0) return baseTreeGeometry
    const host = baseTreeGeometry.rects.get(popoverHostSlot)!
    return {
      ...baseTreeGeometry,
      rects: new Map(baseTreeGeometry.rects).set(-1, host),
      layout: { ...baseTreeGeometry.layout, reader: { width: host.width, height: host.height } },
    }
  }, [baseTreeGeometry, popoverHostSlot])
  const splitTreeSignature = JSON.stringify(reconciledSplitTree)
  useEffect(() => {
    if (windowSplitTree && splitTreeSignature !== JSON.stringify(windowSplitTree)) setWindowSplitTree(reconciledSplitTree)
  }, [splitTreeSignature])
  const responsiveWindows = treeGeometry
    ? { layout: treeGeometry.layout, overflowRows: treeOverflowRows }
    : computeResponsiveWindowLayout({
        arrangement: splitArrangement,
        orientation: splitOrientation,
        width: readerAreaWidth,
        height: windowBudgetHeight,
        requestedCount: splitPaneCount + windowSurfaces.length,
        availableCount: Math.min(splitPinnedSessions.length, splitPaneCount) + windowSurfaces.length,
        maxPanes: splitArrangement === 'split' ? SPLIT_PANE_MAX : SPLIT_PANE_ARRANGED_MAX,
        readerShare: splitReaderShare,
        secondaryShare: splitSecondaryShare,
        bottomShare: splitBottomShare,
        weights: splitWeights,
        minPaneWidth: windowZoom === null ? SPLIT_PANE_MIN_WIDTH : 0,
        minPaneRows: windowZoom === null ? SPLIT_PANE_MIN_ROWS : 0,
        minReaderWidth: windowZoom === null ? MIN_READER_WIDTH : 0,
        minReaderRows: windowZoom === null ? MIN_READER_ROWS : 0,
      })
  const windowOverflowRows = fullscreenMode || windowZoom !== null ? 0 : responsiveWindows.overflowRows
  const windowAreaHeight = Math.max(1, windowBudgetHeight - windowOverflowRows)
  const fittedWindows = responsiveWindows.layout
  const splitLayout = {
    visibleCount: fittedWindows.visibleCount,
    paneExtent: splitAxisStacked ? (fittedWindows.panes[0]?.height ?? 0) : (fittedWindows.panes[0]?.width ?? 0),
    readerExtent: splitAxisStacked ? fittedWindows.reader.height : fittedWindows.reader.width,
  }
  const arrangedLayout = treeGeometry || splitArrangement === 'split' || fullscreenMode ? null : fittedWindows
  const arrangedVisible = arrangedLayout !== null && arrangedLayout.visibleCount > 0
  // The split's own axis only applies to the split arrangement; the others lay
  // the reader out side by side with whatever is beside it.
  const stackedSplit = !treeGeometry && splitAxisStacked && !arrangedVisible
  const visibleSplitPaneCount = fittedWindows.visibleCount
  const stackedPanesVisibleGroup = useStackedPanesVisibleGroup({
    stackedSplit,
    visibleSplitPaneCount,
    treeGeometry,
    orderedWindowKeys,
    pinnedWindowSessions,
    openTabSessions,
    sessionsByKey,
    floatingWindow,
    windowSurfaces,
    popoverTabs,
    windowStacks,
  })
  const { stackedPanesVisible, fittedWindowKeys, openTabByKey, windowItemFor, windowItems, laidOutWindowKeys, floatingKey, liveWindowStacks } =
    stackedPanesVisibleGroup
  later.windowItems = windowItems
  later.floatingKey = floatingKey
  later.liveWindowStacks = liveWindowStacks
  parkedWindowKeysRef.current = new Set([
    ...liveWindowStacks.flat().filter((key) => !laidOutWindowKeys.has(key)),
    ...(floatingKey ? [floatingKey] : []),
    ...shelvedWindowKeys.map((item) => item.key),
  ])
  const floatingItemGroup = useFloatingItemGroup({
    floatingKey,
    windowItemFor,
    liveWindowStacks,
    windowItems,
    splitPinnedKeys,
    selectedSessionKey,
  })
  const { floatingItem, windowStackFor, windowItemKey, splitPaneSessions, visibleWindowSurfaces, lastFocusedSplitPaneRef, selectedWindowIndex } =
    floatingItemGroup
  later.floatingItem = floatingItem
  later.windowStackFor = windowStackFor
  later.windowItemKey = windowItemKey
  // The window showing the selected session, if any.
  selectedWindowHandleRef.current = () => (selectedWindowIndex !== -1 ? splitPaneHandlesRef.current.get(selectedWindowIndex) : undefined)
  const focusedWindowItem =
    splitFocusIndex === null
      ? null
      : splitFocusIndex === FLOATING_PANE_INDEX
        ? floatingItem
        : splitFocusIndex === FULLSCREEN_PANE_INDEX
          ? fullscreenMode && selectedSession
            ? { kind: 'session' as const, session: selectedSession }
            : null
          : (windowItems[splitFocusIndex] ?? null)
  later.focusedWindowItem = focusedWindowItem
  presentationResolverRef.current = (index = splitFocusIndex) =>
    index === 'reader' || index === null
      ? shownPopoverTab
        ? surfaceWindowKey(shownPopoverTab)
        : selectedSessionKey
      : index === FLOATING_PANE_INDEX
        ? floatingKey
        : windowItems[index]
          ? windowItemKey(windowItems[index]!)
          : null
  const focusedSessionPaneKey = focusedWindowItem?.kind === 'session' ? sessionKey(focusedWindowItem.session) : null
  // The selection follows the focused window, however focus got there — but
  // a selection made in the same commit wins (returning a pinned popover
  // selects its session while closing its window moves focus). Following it
  // anyway undid that selection, the selected session was put back in the
  // focused window, and the two effects swapped sessions forever.
  const followedSelectionRef = useRef(selectedSessionKey)
  useEffect(() => {
    const selectionMoved = followedSelectionRef.current !== selectedSessionKey
    followedSelectionRef.current = selectedSessionKey
    if (!focusedSessionPaneKey || selectionMoved) return
    setWorkspaceHasSession(true)
    setComposerPaneTargetKey(focusedSessionPaneKey)
    setSelectedSessionKey(focusedSessionPaneKey)
  }, [focusedSessionPaneKey, selectedSessionKey])
  // `w` closes a window's tab and shows the next one there — the nearest tab
  // no other window shows — or closes the window when every tab is on screen.
  const closeWindowSessionTab = useStableEvent((session: Session) =>
    runCloseWindowSessionTab(
      {
        isolatedView: engineeringLayout.active,
        openTabSessions,
        orderedWindowKeys,
        liveWindowStacks,
        floatingKey,
        windowStackFor,
        closeWindowTab: later.closeWindowTab,
        setOpenTabSessions,
        floatingWindow,
        checkpointWindowLayout: later.checkpointWindowLayout,
        setFloatingWindow,
        setSelectedSessionKey,
        closeFloatingWindow: later.closeFloatingWindow,
        windowItems,
        closeSplitPane: later.closeSplitPane,
        commitWindowKeys: later.commitWindowKeys,
        setWindowStacks,
      },
      session,
    ),
  )
  // The selected session is always on screen: in the focused session window,
  // else the one focused last, else a new window. Browsing the rail is
  // debounced, or every j would remount a window.
  const showSelectedSessionInWindow = useStableEvent(() => {
    if (selectedSession && selectedSessionKey) placeSessionInWindow(selectedSessionKey)
  })
  // The session the rail's highlight came to rest on, in the render that selects it.
  const openBrowsedSession = useStableEvent((session: Session) => {
    const key = sessionKey(session)
    placeSessionInWindow(key)
    if (!bootstrapped || session.isPending) return
    selectedSessionKeyRef.current = key
    browsedSessionOpenedRef.current = key
    void later.refreshSelectedSessionDetail(session, true)
  })
  later.openBrowsedSession = openBrowsedSession
  /** Whether opening it would only show what is in memory. */
  const sessionAtHand = (session: Session): boolean => {
    const revision = sessionTranscriptUpdatedAt(session, sessionsByKeyRef.current.get(sessionKey(session)))
    const held = loader.peek(session, densityRef.current, showToolCallsRef.current)
    return revision !== undefined && held?.revision !== undefined && held.revision >= revision
  }
  const readBrowsedSession = useStableEvent((session: Session, since: number) => {
    const key = sessionKey(session)
    navSelectStartRef.current = { key, at: since }
    const revision = sessionTranscriptUpdatedAt(session, sessionsByKeyRef.current.get(key))
    // A running session is read again whatever is at hand, and a read under way takes the next one when it ends.
    if (
      session.isPending ||
      revision === undefined ||
      foregroundLoadInFlightRef.current ||
      liveTranscriptBaselineRef.current.has(key) ||
      runningSessionsRef.current.some((running) => sessionKey(running) === key) ||
      sessionAtHand(session)
    )
      return null
    return loader.read(session, densityRef.current, showToolCallsRef.current, revision)
  })
  later.readBrowsedSession = readBrowsedSession
  // Its transcript comes in the same render too when it is in memory; one to be read waits for the tabs to stop moving.
  const openTabInWindow = useStableEvent((session: Session) => {
    if (!sessionAtHand(session)) {
      placeSessionInWindow(sessionKey(session))
      return
    }
    navSelectStartRef.current = { key: sessionKey(session), at: performance.now() }
    openBrowsedSession(session)
  })
  // Called with the selection itself where the target is known (a tab), so the root renders once
  // for both; the effect above then finds the session already laid out.
  const placeSessionInWindow = useStableEvent((key: string) => {
    if (shownPopoverTab) return
    if (laidOutWindowKeys.has(key) || parkedWindowKeysRef.current.has(key)) return
    if (legacyReaderSlot && reconciledSplitTree) {
      const tree = adoptPrimaryWindow(reconciledSplitTree, key)
      later.commitWindowKeys(tree.keys, tree)
      setWorkspaceHasSession(true)
      setWorkspaceLaunched(true)
      return
    }
    const targetIndex = splitFocusIndex ?? lastFocusedSplitPaneRef.current
    const target = targetIndex === FLOATING_PANE_INDEX ? null : (windowItems[targetIndex] ?? null)
    // The window that previewed the last session takes the next one.
    const held = waitingPreview(previewWindowRef.current, { pins: splitPinnedKeys, selectedKey: key, parked: parkedWindowKeysRef.current })
    const old = held ? sessionKey(held) : target?.kind === 'session' ? windowItemKey(target) : null
    const nextKeys = old ? orderedWindowKeys.map((entry) => (entry === old ? key : entry)) : [...orderedWindowKeys, key]
    later.commitWindowKeys(nextKeys)
    setWindowSplitTree(reconciledSplitTree ? reconcileWindowSplitTree(reconciledSplitTree, nextKeys, false) : arrangePaneTree(nextKeys, false, 'columns'))
    if (old) setWindowStacks(liveWindowStacks.map((stack) => stack.map((entry) => (entry === old ? key : entry))))
    setWorkspaceHasSession(true)
    setWorkspaceLaunched(true)
  })
  useEffect(() => {
    if (effectiveFocus !== 'sessions') {
      showSelectedSessionInWindow()
      return
    }
    const timer = setTimeout(showSelectedSessionInWindow, DETAIL_OPEN_DELAY_MS)
    return () => clearTimeout(timer)
  }, [selectedSessionIdentity, shownPopoverTab, engineeringLayout.active])
  // Focus with no window under it lands on the window showing the selection.
  useEffect(() => {
    if (effectiveFocus !== 'messages' || splitFocusIndex !== null || hasPrimaryFrame || composerActive) return
    if (selectedWindowIndex === FLOATING_PANE_INDEX) {
      later.focusSplitPane(FLOATING_PANE_INDEX)
      return
    }
    if (!windowItems.length) return
    const shown = windowItems.findIndex((item) => item.kind === 'session' && sessionKey(item.session) === selectedSessionKey)
    later.focusSplitPane(shown >= 0 ? shown : Math.min(lastFocusedSplitPaneRef.current, windowItems.length - 1))
  })
  // With no window at all it goes back to the rail, once the selection's own has had time to open: Enter can come first.
  const focusHasNoWindow =
    effectiveFocus === 'messages' &&
    splitFocusIndex === null &&
    !hasPrimaryFrame &&
    !composerActive &&
    selectedWindowIndex !== FLOATING_PANE_INDEX &&
    !windowItems.length &&
    showRail &&
    !floatingKey
  useEffect(() => {
    if (!focusHasNoWindow) return
    const timer = setTimeout(() => setFocusedPane('sessions'), DETAIL_OPEN_DELAY_MS * 2)
    return () => clearTimeout(timer)
  }, [focusHasNoWindow])
  // A popover tab in the reader's place takes the keys while the reader is focused.
  const popoverTabFocused = Boolean(shownPopoverTab) && splitFocusIndex === null && !windowSurfacePeek && effectiveFocus === 'messages'
  const focusedWindowSurface: WindowSurfaceId | null =
    windowSurfacePeek ?? (focusedWindowItem?.kind === 'surface' ? focusedWindowItem.surface : null) ?? (popoverTabFocused ? shownPopoverTab : null)
  const focusedWindowSurfaceKind: WindowSurfaceKind | null = focusedWindowSurface ? surfaceKindOf(focusedWindowSurface) : null
  const describeCoordinatorWindow = (target: WindowTarget): WindowTarget => {
    const agent = watchedCoordinator?.agents.find((entry) => entry.sessionId && sessionKey({ ...entry, sessionId: entry.sessionId! }) === target.key)
    if (!agent) return target
    const task = watchedCoordinator?.tasks.find((entry) => entry.ownerAgentId === agent.id && !['completed', 'failed', 'cancelled'].includes(entry.status))
    return { ...target, title: `${agent.name} · ${target.title}`, detail: `${agent.role}${task ? ` · ${task.title}` : ''} · ${target.detail}` }
  }
  const windowTargets: WindowTarget[] = [
    ...splitPinnedSessions
      .slice(0, splitPaneCount)
      .map((session) =>
        describeCoordinatorWindow(windowSessionTarget(session, !splitPaneSessions.some((visible) => sessionKey(visible) === sessionKey(session)))),
      ),
    ...windowSurfaces.map((surface) => ({
      key: surfaceWindowKey(surface),
      title: surfaceTitle(surface),
      detail: `${gitRepoCwd || process.cwd()} · surface${visibleWindowSurfaces.includes(surface) ? '' : ' · hidden'}`,
      hidden: !visibleWindowSurfaces.includes(surface),
      surface,
    })),
  ]
  // The overview includes every session owned by this workspace, including
  // overflowed sessions that have not made it into the currently pinned panes.
  // Keep those entries pickable so choosing one can swap it into the layout.
  for (const session of [...openTabSessions, ...(workspaceReaderSession ? [workspaceReaderSession] : [])]) {
    const key = sessionKey(session)
    if (!windowTargets.some((target) => target.key === key)) {
      windowTargets.push(describeCoordinatorWindow(windowSessionTarget(session, true)))
    }
  }
  for (const id of popoverTabs)
    windowTargets.push({ key: surfaceWindowKey(id), title: surfaceTitle(id), detail: 'workspace tab', surface: id, hidden: shownPopoverTab !== id })
  // Background tabs and the floating window are windows too, for the switcher.
  for (const key of parkedWindowKeysRef.current) {
    if (windowTargets.some((target) => target.key === key)) continue
    const item = windowItemFor(key)
    if (item.kind === 'session' && !item.session) continue
    windowTargets.push(
      item.kind === 'session'
        ? {
            ...describeCoordinatorWindow(windowSessionTarget(item.session, true)),
            detail: `${key === floatingKey ? 'floating window' : 'background tab'} · ${windowSessionTarget(item.session, false).detail}`,
          }
        : { key, title: surfaceTitle(item.surface), detail: key === floatingKey ? 'floating window' : 'background tab', hidden: true, surface: item.surface },
    )
  }
  const currentFocusedTargetKey =
    splitFocusIndex === null
      ? shownPopoverTab
        ? surfaceWindowKey(shownPopoverTab)
        : selectedSessionKey
      : focusedWindowItem
        ? windowItemKey(focusedWindowItem)
        : null
  for (const target of windowTargets) {
    const inWorkspaceTab = popoverTabs.includes(target.surface ?? '')
    const overflow = orderedWindowKeys.includes(target.key) && !fittedWindowKeys.includes(target.key)
    const isFloating = target.key === floatingKey
    const hiddenByZoom = windowPresentation?.mode === 'zoom' && windowPresentation.target !== target.key
    const hiddenByFullscreen = windowPresentation?.mode === 'fullscreen' && windowPresentation.target !== target.key
    const focused = windowPresentation?.target === target.key || (!windowPresentation && currentFocusedTargetKey === target.key)
    if (inWorkspaceTab && shownPopoverTab !== target.surface) {
      target.hidden = true
      target.detail = 'workspace tab · select from the tab strip (←/→)'
    } else if (hiddenByFullscreen) {
      target.hidden = true
      target.detail = `hidden by fullscreen · Ctrl+B p to switch target · Shift+Z to restore${focused ? ' · owns input' : ''}`
    } else if (hiddenByZoom) {
      target.hidden = true
      target.detail = `hidden by zoom · Ctrl+B p to switch target · Ctrl+B m to restore${focused ? ' · owns input' : ''}`
    } else if (overflow) {
      target.hidden = true
      target.detail = `overflow · Ctrl+B p, then select this window${focused ? ' · owns input' : ''}`
    } else if (isFloating) {
      target.hidden = Boolean(hiddenByZoom || hiddenByFullscreen)
      target.detail = `${hiddenByZoom || hiddenByFullscreen ? 'floating · hidden by presentation' : 'floating window'} · Ctrl+B p, then select this window${focused ? ' · owns input' : ''}`
    } else if (target.hidden) {
      target.detail = `${target.detail.replace(/ · hidden$/, '')} · background tab · Ctrl+B p, then select this window${focused ? ' · owns input' : ''}`
    } else if (focused) {
      const capture = target.surface ? windowSurfaceCaptureRef.current.get(target.surface) : undefined
      const captureHint = capture === 'terminal' ? ' · terminal receives keys' : capture === 'input' ? ' · editor input receives keys' : ''
      target.detail = `${target.detail} · owns input${captureHint}`
    }
  }
  const overflowWindowItems: WindowItem[] = orderedWindowKeys.filter((key) => !fittedWindowKeys.includes(key)).map(windowItemFor)
  const focusedWindowKey = splitFocusIndex === null ? null : focusedWindowItem?.kind === 'session' ? sessionKey(focusedWindowItem.session) : null
  useLayoutEffect(() => {
    windowObservedFocusRef.current = focusedWindowKey
  }, [focusedWindowKey])
  const reportWindowActivity = useCallback(
    (key: string, version: string, errorVersion: string | null) => {
      setWindowAttention((previous) => {
        const before = previous.get(key)
        const next = observeWindowAttention(before, 'transcript', version, errorVersion, key === windowObservedFocusRef.current)
        if (next === before) return previous
        return new Map(previous).set(key, next)
      })
    },
    [setWindowAttention],
  )
  // Which open windows wait on the user. A session in no window is the rail's to show.
  const windowNeedsInputKeys = useDerivedData(
    [attentionItemsCell],
    () =>
      new Set(
        attentionItemsCell
          .get()
          .filter(
            (item) =>
              attentionItemNeedsInput(item) &&
              (item.sessionKey === selectedSessionKey || splitPinnedKeys.includes(item.sessionKey) || openTabByKey.has(item.sessionKey)),
          )
          .map((item) => item.sessionKey),
      ),
  )
  const windowPinSignature = splitPinnedKeys.join('\u0000')
  useEffect(
    () =>
      runWindowAttentionEffect({
        setWindowAttention,
        selectedSessionKey,
        splitPinnedKeys,
        sessionsByKeyRef,
        focusedWindowKey,
        openTabSessions,
      }),
    [sessions, windowPinSignature, selectedSessionKey, focusedWindowKey, openTabSessions, setWindowAttention],
  )
  const badgeForWindow = (key: string, compact = false) =>
    [
      coordinatorBadges.get(key) ? (compact ? '?' : coordinatorBadges.get(key)) : null,
      windowAttentionBadge({ ...windowAttention.get(key), needsInput: windowNeedsInputKeys.has(key) }, compact),
    ]
      .filter(Boolean)
      .join(' · ') || null
  // The window holding the transcript being read, whichever renderer draws it:
  // the reader's own chrome (composer bar, status widths) is sized to it.
  const transcriptWindowIndex = selectedWindowIndex
  const transcriptWindowFloating = transcriptWindowIndex === FLOATING_PANE_INDEX
  // Where the reader's chrome goes when panes draw the transcript: the window
  // showing the selected session, else the focused (or last focused) one.
  const chromeWindowIndex = selectedWindowIndex !== -1 ? selectedWindowIndex : (splitFocusIndex ?? lastFocusedSplitPaneRef.current)
  const treeReaderRect =
    transcriptWindowFloating && floatingWindow && !fullscreenMode
      ? clampFloatingRect(floatingWindow.rect, { width: readerAreaWidth, height: windowAreaHeight })
      : treeGeometry
        ? ((transcriptWindowIndex >= 0 ? treeGeometry.rects.get(transcriptWindowIndex) : treeGeometry.rects.get(-1)) ?? {
            x: 0,
            y: 0,
            ...treeGeometry.layout.reader,
          })
        : transcriptWindowIndex >= 0 && !transcriptWindowFloating && !fullscreenMode && fittedWindows.panes[transcriptWindowIndex]
          ? { x: 0, y: 0, ...fittedWindows.panes[transcriptWindowIndex]! }
          : null
  const activeTranscriptWidth = treeReaderRect
    ? treeReaderRect.width
    : arrangedVisible
      ? arrangedLayout.reader.width
      : stackedSplit
        ? readerAreaWidth
        : splitLayout.readerExtent
  const openCodeContextWidth =
    viewContextSidebar && visibleSplitPaneCount === 0
      ? Math.min(Math.max(24, Math.floor(activeTranscriptWidth * 0.22)), Math.max(activeTranscriptWidth - MIN_READER_WIDTH, 0))
      : 0
  const rightPaneWidth = activeTranscriptWidth - openCodeContextWidth
  // Row budget the reader column actually gets. Stacked panes take theirs out
  // of it, so every downstream height (transcript viewport included) must be
  // measured from this rather than from the whole frame. In the grid the
  // reader has the top row only.
  const readerRowBudget = treeReaderRect
    ? treeReaderRect.height + (mainContentHeight - windowBudgetHeight)
    : arrangedVisible && arrangedLayout.reader.height < windowAreaHeight
      ? arrangedLayout.reader.height + (mainContentHeight - windowBudgetHeight)
      : stackedPanesVisible
        ? splitLayout.readerExtent + (mainContentHeight - windowBudgetHeight)
        : mainContentHeight - windowOverflowRows
  const splitPaneKeys = splitPaneSessions.map((pane) => sessionKey(pane))
  const splitPaneKeysSignature = splitPaneKeys.join('\u0000')
  // Live slices for the split panes. The app-wide live list is already tagged
  // by session, so a pane needs no second subscription — but each slice keeps
  // its array identity across polls (the same trick the reader uses) so an idle
  // pane's card pipeline bails out instead of reformatting every 2s.
  const splitPaneLiveCacheRef = useRef(new Map<string, ThreadedMessage[]>())
  const splitPaneLiveMessages = useMemo(() => {
    const cache = splitPaneLiveCacheRef.current
    return groupItemsBySplitPaneKey(splitPaneKeys, liveTranscriptMessages, liveMessageSessionKey, cache)
  }, [liveTranscriptMessages, splitPaneKeysSignature])
  useEffect(() => {
    splitPaneLiveCacheRef.current = splitPaneLiveMessages
  }, [splitPaneLiveMessages])
  const splitPaneRunningKeysGroup = useSplitPaneRunningKeysGroup({
    runningSessionsCell,
    windowSessionKeys: [...splitPinnedKeys, selectedSessionKey ?? '', floatingWindow?.key ?? ''],
    rightPaneWidth,
    taskPanelVisible,
    surfacePanelOnRight,
    showRail,
    sidebarWidth,
    readerAreaWidth,
    width,
    fullscreenMode,
    height,
    composerDraft,
    composerInReaderColumn: viewSpec.composerWidth === 'reader',
    composerMaxWidth:
      transcriptWidth !== 'full' && viewSpec.composerWidth === 'reader' && viewSpec.proseColumns !== 'auto' ? Number(viewSpec.proseColumns) + 4 : undefined,
    composerPromptIcon,
    embeddedComposer,
  })
  const { composerLineCounts, textareaInnerWidth, composerWindowInputWidth } = splitPaneRunningKeysGroup
  later.textareaInnerWidth = textareaInnerWidth
  later.composerWindowInputWidth = composerWindowInputWidth
  composerDraftShapeRef.current = { ...composerLineCounts, lines: composerDraftLines, attachments: '' }

  return {
    ...stackedPanesVisibleGroup,
    ...floatingItemGroup,
    ...splitPaneRunningKeysGroup,
    primaryLeaf,
    reconciledSplitTree,
    splitTreeLimits,
    popoverHostSlot,
    windowNumberOffset,
    treeGeometry,
    windowOverflowRows,
    windowAreaHeight,
    fittedWindows,
    arrangedLayout,
    arrangedVisible,
    stackedSplit,
    visibleSplitPaneCount,
    focusedWindowItem,
    closeWindowSessionTab,
    openBrowsedSession,
    readBrowsedSession,
    openTabInWindow,
    popoverTabFocused,
    focusedWindowSurface,
    focusedWindowSurfaceKind,
    windowTargets,
    overflowWindowItems,
    focusedWindowKey,
    reportWindowActivity,
    windowNeedsInputKeys,
    badgeForWindow,
    chromeWindowIndex,
    rightPaneWidth,
    readerRowBudget,
    splitPaneLiveMessages,
  } as const
}
