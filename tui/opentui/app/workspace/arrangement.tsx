/** @jsxImportSource @opentui/react */
// Moving windows: tabs in a frame, floating, dragging, dropping and swapping.
import { useStableEvent } from '../../useStableEvent'
import type { WindowSurfaceId } from '../SplitTranscriptPane'
import { surfaceKindOf, surfaceTitle } from '../../windowSurfaceNames'
import type { WindowLayoutAction } from '../../WindowLayoutPicker'
import { movePaneToEdge, arrangePaneTree, type WindowSplitTree } from '../../windowSplitTree'
import { sessionKey } from '../sessionList'
import { isSurfaceWindowKey, surfaceIdOfKey, surfaceWindowKey, swapWindowSlots, moveWindowBeside } from '../../windowOrder'
import { useRef, useMemo } from 'react'
import type { Session } from '../../../../lib/types'
import { type WindowSessionDrop, planWindowSessionDrop } from '../../windowOperations'
import { writeTuiSplitPanes } from '../../../../lib/tui/service'
import { fitText } from '../../textLayout'
import { formatSessionTitle } from '../../../format'
import type { WindowDropZone } from '../../windowLayout'
import { SPLIT_PANE_MAX, FLOATING_PANE_INDEX } from '../layoutConstants'
import {
  runTabWindowOnto,
  runBreakOutWindowTab,
  runMoveFloatGesture,
  runEndFloatGesture,
  runCancelPointerGesture,
  runDropSessionOnSurfaceWindow,
} from '../actions/windows'
import { replaceWindowKey, stackNeighbour, removeFromStack, stackSuccessor, clampFloatingRect, defaultFloatingRect } from '../../windowTabs'
import { useCell } from '../../cell'
import { createCachedLookup } from '../cachedLookup'
import { useDropTargetAtGroup } from '../slices/dropTargetAt'
import { loadEarlierHistory } from '../actions/earlierHistory'
import { tabIndexAt } from '../../SessionTabConnection'
import { useDragSplitDividerGroup } from '../slices/dragSplitDivider'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { SessionActions } from './sessionActions'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginServices } from './services'
import type { Later } from './later'

// Named here, not read from the lazily loaded picker, so applying a layout can say what it did.
const WINDOW_LAYOUT_NOTICE_LABELS: Record<WindowLayoutAction, string> = {
  'reader-left': 'Focused pane on the left',
  'reader-right': 'Focused pane on the right',
  'reader-top': 'Focused pane on top',
  'reader-bottom': 'Focused pane below',
  fill: 'Zoom focused pane',
  two: 'Two panes',
  'main-stack': 'Focused pane and a stack',
  grid: 'Grid of four',
  'grid-six': 'Grid of six',
  fullscreen: 'Fullscreen',
}

export type WindowMoves = ReturnType<typeof useWindowMoves>

export function useWindowMoves({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  rail,
  composer,
  geometry,
  reader,
  sessionActions,
  position,
  presentation,
  layouts,
  surfaces,
  services,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  rail: RailModel
  composer: ComposerModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  sessionActions: SessionActions
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  surfaces: SurfaceWindows
  services: PluginServices
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey } = props
  const {
    setWorkspaceHasSession,
    renderer,
    windowPresentation,
    setWindowPresentation,
    fullscreenMode,
    splitPaneCount,
    setSplitPaneCount,
    splitPinnedKeys,
    setSplitPinnedKeys,
    splitOrientation,
    setSplitOrientation,
    splitReaderShare,
    setSplitReaderShare,
    splitArrangement,
    splitReaderLast,
    windowSplitTree,
    setWindowSplitTree,
    treeDividerDragCell,
    setTreeDividerDrag,
    treeDividerCheckpointedRef,
    treeDividerActivePathRef,
    windowPickerOpen,
    setWindowPickerOpen,
    setOverviewPendingTarget,
    setWindowSurfacePeek,
    windowLayoutPreviewCell,
    savedWindowLayoutsCell,
    windowSurfaces,
    setWindowSurfaces,
    popoverTabs,
    shownPopoverTab,
    bodyOrigin,
    engineeringLayout,
    pendingSurfaceFocusRef,
    setWindowOrder,
    setWindowStacks,
    floatingWindow,
    setFloatingWindow,
    floatGestureRef,
    setFloatGesturing,
    parkedWindowKeysRef,
    windowSurfaceKeysRef,
    windowSurfaceCaptureRef,
    setWindowZoom,
    windowPickerKeyHandlerRef,
    windowAreaRef,
    sessionDragCell,
    setSessionDrag,
    sessionPressRef,
    setSessionPressing,
    splitDividerDraggingCell,
    setSplitDividerDragging,
    splitSecondaryShare,
    setSplitSecondaryShare,
    splitBottomShare,
    splitWeights,
    setSplitWeights,
    splitDividerPointCell,
    setSplitDividerPoint,
    sessionDragImplRef,
    splitPaneActionsRef,
    floatGestureImplRef,
    splitFocusIndex,
    setSplitFocusIndex,
  } = shell
  const { sessions, setSelectedSessionKey } = selection
  const { setError, setFocusedPane, openTabSessions, setOpenTabSessions, tabSelectRef, loader, sessionDetailMtimeRef } = interaction
  const { clearClosedSession, selectedSession, hasPrimaryFrame } = lifecycle
  const { selectSidebarSession } = rail
  const { readerAreaWidth, splitCandidateSessions, windowBudgetHeight, orderedWindowKeys, windowZoom } = composer
  const {
    primaryLeaf,
    reconciledSplitTree,
    splitTreeLimits,
    windowNumberOffset,
    windowAreaHeight,
    fittedWindows,
    stackedSplit,
    visibleSplitPaneCount,
    fittedWindowKeys,
    openTabByKey,
    windowItems,
    laidOutWindowKeys,
    floatingKey,
    liveWindowStacks,
    windowStackFor,
    windowItemKey,
    pinIndexOfWindow,
    focusedWindowItem,
  } = geometry
  const { visibleTabSessions, pinnedRowCount, refreshSelectedSessionDetail } = reader
  const { selectTabSession } = sessionActions
  const { showNotice } = position
  const { presentWindow, toggleFullscreenMode, checkpointWindowLayout } = presentation
  const {
    undoWindowLayout,
    currentPaneTree,
    rememberClosedWindow,
    applySplitPaneCount,
    closeSplitPane,
    setWindowArrangement,
    moveSessionTabTo,
    openSessionMenu,
    surfaceRestorable,
  } = layouts
  const { closeSurfaceWindow, closePopoverTab } = surfaces
  const { moveStandardSurfaceToPanel } = services

  const moveSurfaceToPanel = useStableEvent((surface: WindowSurfaceId) => {
    if (surfaceKindOf(surface) !== 'engineering-inspector') {
      moveStandardSurfaceToPanel(surface)
      return
    }
    closeSurfaceWindow(surface, true)
    engineeringLayout.setPreferences((previous) => ({ ...previous, inspectorPlacement: 'dock', inspectorOpen: true, inspectorExpanded: false }))
    later.focusReaderFromSplit()
  })

  const planPaneArrangement = (action: WindowLayoutAction) => {
    const focused = splitFocusIndex ?? 0
    if (action.startsWith('reader-')) return movePaneToEdge(currentPaneTree(), focused, action.slice(7) as 'left' | 'right' | 'top' | 'bottom')
    const wanted = action === 'two' ? 2 : action === 'grid-six' ? 6 : action === 'grid' ? 4 : 3
    const keys = [...orderedWindowKeys]
    const candidates = [...openTabSessions, ...sessions].filter(
      (session, index, all) => all.findIndex((entry) => sessionKey(entry) === sessionKey(session)) === index,
    )
    if (keys.some((key) => !isSurfaceWindowKey(key)))
      for (const candidate of candidates) {
        if (keys.length >= wanted) break
        const key = sessionKey(candidate)
        if (!keys.includes(key) && !parkedWindowKeysRef.current.has(key)) keys.push(key)
      }
    return arrangePaneTree(keys, false, action === 'main-stack' ? 'stack' : action === 'grid' || action === 'grid-six' ? 'grid' : 'columns', focused)
  }
  // ⌃B space: tmux's next-layout over the menu's arrangements, remembering where it left off.
  const cycledLayoutRef = useRef(-1)
  const cycleWindowLayout = useStableEvent(() => {
    const order: Array<{ action: WindowLayoutAction; label: string }> = [
      { action: 'two', label: 'Two panes' },
      { action: 'main-stack', label: 'Focused pane and a stack' },
      { action: 'grid', label: 'Grid of four' },
      { action: 'grid-six', label: 'Grid of six' },
    ]
    cycledLayoutRef.current = (cycledLayoutRef.current + 1) % order.length
    const next = order[cycledLayoutRef.current]!
    applyWindowLayout(next.action)
    showNotice('info', `Layout · ${next.label} · ⌃B space for the next`)
  })
  // Stable, so the picker does not re-register its key handler on every root render.
  const setWindowPickerKeyHandler = useStableEvent((handler: (key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean) => {
    windowPickerKeyHandlerRef.current = handler
  })
  const applyWindowLayout = useStableEvent((action: WindowLayoutAction) => {
    setWindowSurfacePeek(null)
    setWindowPickerOpen(false)
    if (action === 'fullscreen') {
      presentWindow('fullscreen')
      return
    }
    if (action === 'fill') {
      presentWindow('zoom')
      return
    }
    const next = planPaneArrangement(action)
    if (!next) {
      showNotice('info', 'Open a pane before choosing a layout')
      return
    }
    checkpointWindowLayout()
    setWindowZoom(null)
    const additions = [...openTabSessions, ...sessions].filter((session) => next.keys.includes(sessionKey(session)))
    setOpenTabSessions((current) => [...current, ...additions.filter((session) => !current.some((tab) => sessionKey(tab) === sessionKey(session)))])
    commitWindowKeys(next.keys, next)
    showNotice('info', `Layout · ${WINDOW_LAYOUT_NOTICE_LABELS[action]}`)
  })

  const applyWindowSessionDrop = useStableEvent((session: Session, drop: WindowSessionDrop) => {
    const key = sessionKey(session)
    const plan = planWindowSessionDrop(
      {
        arrangement: splitArrangement,
        orientation: splitOrientation,
        readerLast: splitReaderLast,
        count: splitPaneCount,
        pins: splitPinnedKeys,
      },
      key,
      drop,
    )
    if (!plan) {
      showNotice('info', 'The layout is full · drop on a pane’s middle to replace it')
      return
    }
    checkpointWindowLayout()
    setOpenTabSessions((prev) => (prev.some((tab) => sessionKey(tab) === key) ? prev : [...prev, session]))
    setSplitPinnedKeys(plan.pins)
    setWindowArrangement(plan.arrangement, plan.readerLast)
    applySplitOrientation(plan.orientation, true)
    setSplitPaneCount(plan.count)
    if (!engineeringLayout.active) void writeTuiSplitPanes(plan.count).catch(() => {})
    showNotice('info', `${fitText(formatSessionTitle(session), 40).trimEnd()} · window moved`)
  })

  // Replace window `index` with `session`; a session already in another pane swaps with it.
  // Drop plans work on the pins, so a window index becomes its session's pin index.
  const dropSessionOnPane = useStableEvent((session: Session, index: number, fromPane: number | null) => {
    const pin = pinIndexOfWindow(index)
    if (fromPane !== index && pin >= 0) applyWindowSessionDrop(session, { kind: 'replace', index: pin })
  })
  const insertSessionBesidePane = useStableEvent((session: Session, index: number, edge: WindowDropZone) => {
    const pin = pinIndexOfWindow(index)
    if (pin >= 0) applyWindowSessionDrop(session, { kind: 'insert', index: pin, edge })
  })

  // Lay out exactly `keys` (every window in display order): the pins, the
  // surface windows and the slot order all follow from it. Tabs and floating
  // windows are moved by handing this a list with them in or out.
  const commitWindowKeys = useStableEvent((keys: string[], tree?: WindowSplitTree) => {
    const sessionKeys = keys.filter((key) => !isSurfaceWindowKey(key))
    setWindowOrder(keys)
    setWindowSurfaces(keys.filter(isSurfaceWindowKey).map(surfaceIdOfKey))
    setSplitPinnedKeys(sessionKeys)
    setSplitPaneCount(sessionKeys.length)
    // Swapping tabs replaces a pin without changing the split preference.
    // Saving it synchronously reads, writes and renames tui.json.
    if (!engineeringLayout.active && sessionKeys.length !== splitPaneCount) void writeTuiSplitPanes(sessionKeys.length).catch(() => {})
    if (tree) setWindowSplitTree(tree)
    else if (!windowSplitTree && splitArrangement === 'split' && keys.length > SPLIT_PANE_MAX) setWindowArrangement('main-stack', splitReaderLast)
  })
  later.commitWindowKeys = commitWindowKeys
  const windowKeyTitle = (key: string) =>
    isSurfaceWindowKey(key)
      ? surfaceTitle(surfaceIdOfKey(key))
      : (() => {
          const session = openTabByKey.get(key) ?? sessions.find((entry) => sessionKey(entry) === key)
          return session ? formatSessionTitle(session) : key
        })()
  // `key` becomes a tab of `anchor`'s frame, and the frame shows it.
  const tabWindowOnto = useStableEvent((key: string, anchor: string, session?: Session) =>
    runTabWindowOnto(
      {
        isolatedView: engineeringLayout.active,
        shownPopoverTab,
        checkpointWindowLayout,
        liveWindowStacks,
        laidOutWindowKeys,
        currentPaneTree,
        closePopoverTab,
        setWindowZoom,
        setWindowStacks,
        orderedWindowKeys,
        commitWindowKeys,
        setOverviewPendingTarget,
        openTabByKey,
        setOpenTabSessions,
        floatingKey,
        setFloatingWindow,
        shownFirstWindowKeys,
        showNotice,
        windowKeyTitle,
      },
      key,
      anchor,
      session,
    ),
  )
  // Show tab `key` in its frame.
  const activateWindowTab = useStableEvent((key: string) => {
    const stack = windowStackFor(key)
    const frame = stack?.find((member) => laidOutWindowKeys.has(member))
    if (!stack || !frame || frame === key) return
    checkpointWindowLayout()
    if (windowPresentation) setWindowPresentation({ ...windowPresentation, target: key })
    commitWindowKeys(replaceWindowKey(shownFirstWindowKeys(), frame, key))
    if (!isSurfaceWindowKey(key)) {
      setWorkspaceHasSession(true)
      setComposerPaneTargetKey(key)
      setSelectedSessionKey(key)
      const index = windowItems.findIndex((item) => windowItemKey(item) === frame)
      if (index >= 0) setSplitFocusIndex(index)
      setFocusedPane('messages')
    }
  })
  later.activateWindowTab = activateWindowTab
  const stepWindowTab = useStableEvent((delta: number) => {
    const item = focusedWindowItem
    const key = item ? windowItemKey(item) : null
    const stack = key ? windowStackFor(key) : null
    const next = key && stack ? stackNeighbour(stack, key, delta) : null
    if (!next) {
      showNotice('info', 'This window has no other tabs · ⌃B t makes it a tab of the one before')
      return
    }
    activateWindowTab(next)
  })
  const dropWindowSurfaceState = (key: string) => {
    if (!isSurfaceWindowKey(key)) return
    windowSurfaceKeysRef.current.delete(surfaceIdOfKey(key))
    windowSurfaceCaptureRef.current.delete(surfaceIdOfKey(key))
  }
  // Close one tab: the frame goes on showing the next one.
  const closeWindowTab = useStableEvent((key: string, remember = true) => {
    const stack = windowStackFor(key)
    if (!stack) return
    if (remember) rememberClosedWindow(key)
    checkpointWindowLayout()
    setWindowStacks(removeFromStack(liveWindowStacks, key))
    if (laidOutWindowKeys.has(key)) {
      const successor = stackSuccessor(stack, key)
      if (successor) commitWindowKeys(replaceWindowKey(shownFirstWindowKeys(), key, successor))
    }
    clearClosedSession(key)
    dropWindowSurfaceState(key)
  })
  later.closeWindowTab = closeWindowTab
  // ⌃B ! — the tab leaves its frame and becomes a window of its own beside it.
  const breakOutWindowTab = useStableEvent((key: string) =>
    runBreakOutWindowTab(
      {
        isolatedView: engineeringLayout.active,
        windowStackFor,
        showNotice,
        laidOutWindowKeys,
        currentPaneTree,
        readerAreaWidth,
        windowAreaHeight,
        splitTreeLimits,
        checkpointWindowLayout,
        setWindowStacks,
        liveWindowStacks,
        setWindowZoom,
        commitWindowKeys,
        setOverviewPendingTarget,
        floatWindowKey,
      },
      key,
    ),
  )
  // ⌃B t — the focused window becomes a tab of the window before it.
  const tabFocusedWindow = useStableEvent((target: number | null = splitFocusIndex) => {
    if (target === null && shownPopoverTab && windowItems[0]) {
      const id = shownPopoverTab
      checkpointWindowLayout()
      closePopoverTab(id, true)
      tabWindowOnto(surfaceWindowKey(id), windowItemKey(windowItems[0]))
      return
    }
    if (target === FLOATING_PANE_INDEX && floatingKey && windowItems[0]) {
      tabWindowOnto(floatingKey, windowItemKey(windowItems[0]))
      return
    }
    if (target === null || target === FLOATING_PANE_INDEX || !windowItems[target]) {
      showNotice('info', 'Open another pane to create a tab group')
      return
    }
    const anchor = windowItems[target === 0 ? 1 : target - 1]
    if (!anchor) {
      showNotice('info', 'No other window to join')
      return
    }
    const key = windowItemKey(windowItems[target]!)
    tabWindowOnto(key, windowItemKey(anchor))
    setSplitFocusIndex(Math.max(0, target === 0 ? 0 : target - 1))
  })

  // ⌃B f — the focused window floats over the layout; again, it docks back.
  const floatWindowKey = useStableEvent((key: string, session?: Session) => {
    checkpointWindowLayout()
    const area = windowAreaRect() ?? { width: readerAreaWidth, height: windowAreaHeight }
    let keys = shownFirstWindowKeys()
    if (floatingKey) keys = [...keys, floatingKey]
    const stack = windowStackFor(key)
    if (stack) {
      setWindowStacks(removeFromStack(liveWindowStacks, key))
      const successor = laidOutWindowKeys.has(key) ? stackSuccessor(stack, key) : null
      if (successor) keys = replaceWindowKey(keys, key, successor)
    }
    if (session && !openTabByKey.has(key))
      setOpenTabSessions((prev) => (prev.some((tab) => sessionKey(tab) === sessionKey(session)) ? prev : [...prev, session]))
    const slot = keys.indexOf(key)
    commitWindowKeys(keys.filter((entry) => entry !== key))
    setFloatingWindow({
      key,
      slot: slot < 0 ? fittedWindowKeys.length : slot,
      rect: floatingWindow?.key === key ? clampFloatingRect(floatingWindow.rect, area) : defaultFloatingRect(area),
    })
    setWindowZoom(null)
    setFocusedPane('messages')
    setSplitFocusIndex(FLOATING_PANE_INDEX)
    showNotice('info', `${fitText(windowKeyTitle(key), 40).trimEnd()} floats · drag its title, ◢ resizes · ⌃B f docks it`)
  })
  const dockFloatingWindow = useStableEvent(() => {
    if (!floatingKey) return
    checkpointWindowLayout()
    // Back in its old slot, and among the windows shown: past them it would dock out of sight.
    const keys = shownFirstWindowKeys()
    keys.splice(Math.min(floatingWindow?.slot ?? keys.length, fittedWindowKeys.length), 0, floatingKey)
    commitWindowKeys(keys)
    setFloatingWindow(null)
    if (isSurfaceWindowKey(floatingKey)) pendingSurfaceFocusRef.current = surfaceIdOfKey(floatingKey)
    else setSplitFocusIndex(null)
    setOverviewPendingTarget(floatingKey)
  })
  const closeFloatingWindow = useStableEvent((remember = true) => {
    if (!floatingKey) return
    if (remember) rememberClosedWindow(floatingKey)
    checkpointWindowLayout()
    dropWindowSurfaceState(floatingKey)
    setFloatingWindow(null)
    clearClosedSession(floatingKey)
    if (splitFocusIndex === FLOATING_PANE_INDEX) setSplitFocusIndex(hasPrimaryFrame ? null : windowItems.length ? 0 : null)
  })
  later.closeFloatingWindow = closeFloatingWindow
  const toggleFloatingFocused = useStableEvent((target: number | null = splitFocusIndex) => {
    if (target === null && shownPopoverTab) {
      const id = shownPopoverTab
      checkpointWindowLayout()
      closePopoverTab(id, true)
      floatWindowKey(surfaceWindowKey(id))
      return
    }
    if (target === FLOATING_PANE_INDEX && floatingKey) {
      dockFloatingWindow()
      return
    }
    const item = target === null ? null : windowItems[target]
    if (!item) {
      if (floatingKey) {
        setFocusedPane('messages')
        setSplitFocusIndex(FLOATING_PANE_INDEX)
        return
      }
      showNotice('info', 'Focus a pane to float it')
      return
    }
    floatWindowKey(windowItemKey(item))
  })
  // A shell straight into a floating window, like tmux's popup.
  const floatNewShell = useStableEvent(() => {
    let surface: WindowSurfaceId = 'terminal'
    const taken = new Set([...windowSurfaces, ...popoverTabs, ...[...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)])
    for (let instance = 2; taken.has(surface); instance += 1) surface = `terminal#${instance}`
    floatWindowKey(surfaceWindowKey(surface))
  })
  const startFloatGesture = (mode: 'move' | 'resize', event: { x: number; y: number }) => {
    // A press always begins a gesture: one still recorded is a release that never arrived.
    if (!floatingWindow || windowPresentation) return
    floatGestureRef.current = {
      mode,
      x: event.x,
      y: event.y,
      rect: clampFloatingRect(floatingWindow.rect, { width: readerAreaWidth, height: windowAreaHeight }),
    }
    setFloatGesturing(true)
  }
  // Where a floating window let go here would dock: a window's title row
  // makes it a tab there, the window area's outer edge puts it back in the layout.
  const floatDockTarget = (point: { x: number; y: number }): { kind: 'tab'; pane: number } | { kind: 'edge' } | null => {
    const area = windowAreaRect()
    if (!area) return null
    const target = dropTargetAt(point)
    // A title row, not a window's middle: a float is moved over windows all the
    // time, and letting go there must leave it floating where it was put.
    if (target.pane !== null && target.title) return { kind: 'tab', pane: target.pane }
    if (point.x <= area.x || point.x >= area.x + area.width - 1 || point.y >= area.y + area.height - 1) return { kind: 'edge' }
    return null
  }
  const floatDockHintCell = useCell<{ label: string; rect: { x: number; y: number; width: number; height: number }; x: number; y: number } | null>(null),
    setFloatDockHint = floatDockHintCell.set
  const moveFloatGesture = (event: { x: number; y: number }) =>
    runMoveFloatGesture(
      {
        isolatedView: engineeringLayout.active,
        floatGestureRef,
        floatingWindow,
        checkpointWindowLayout,
        floatDockTarget,
        windowAreaRect,
        rectOf,
        dropTargetAt,
        nestedDropPlan,
        setFloatDockHint,
        windowNumberOffset,
        readerAreaWidth,
        windowAreaHeight,
        setFloatingWindow,
      },
      event,
    )
  floatGestureImplRef.current = {
    start: (event) => startFloatGesture('move', event),
    move: (event) => moveFloatGesture(event),
    end: (event) => endFloatGesture(event),
  }
  const endFloatGesture = (event?: { x: number; y: number }) =>
    runEndFloatGesture(
      {
        isolatedView: engineeringLayout.active,
        floatGestureRef,
        setFloatGesturing,
        setFloatDockHint,
        floatingKey,
        dropTargetAt,
        nestedDropPlan,
        setFloatingWindow,
        applyNestedDrop,
        floatDockTarget,
        windowItems,
        tabWindowOnto,
        windowItemKey,
        dockFloatingWindow,
      },
      event,
    )
  // Esc during a drag puts everything back as it was when the drag started.
  const cancelPointerGesture = () =>
    runCancelPointerGesture({
      isolatedView: engineeringLayout.active,
      treeDividerDrag: treeDividerDragCell.get(),
      setTreeDividerDrag,
      treeDividerActivePathRef,
      treeDividerCheckpointedRef,
      undoWindowLayout,
      floatGestureRef,
      setFloatGesturing,
      setFloatDockHint,
      setFloatingWindow,
      sessionPressRef,
      setSessionPressing,
      setSessionDrag,
      splitDividerDragging: splitDividerDraggingCell.get(),
      splitDividerPoint: splitDividerPointCell.get(),
      setSplitDividerDragging,
      setSplitDividerPoint,
    })

  // Set the window order and keep the pins in the same order: sessions fill
  // their slots in pin order, so a pin order that disagreed would undo the move.
  // Visible sessions lead the pins, so a move among them never changes which
  // sessions fit; the hidden ones keep their pin order behind them.
  const applyWindowOrder = useStableEvent((next: string[]) => {
    setWindowOrder(next)
    const shown = new Set(fittedWindowKeys)
    const sessionsInOrder = next.filter((key) => !isSurfaceWindowKey(key) && shown.has(key))
    setSplitPinnedKeys((current) => [...sessionsInOrder, ...current.filter((key) => !sessionsInOrder.includes(key))])
  })
  // The windows on screen, then the hidden ones: every move is made on this,
  // so a hidden session's slot between two visible windows cannot pull a
  // visible session into the place another window was moved to.
  const shownFirstWindowKeys = () => [...fittedWindowKeys, ...orderedWindowKeys.filter((key) => !fittedWindowKeys.includes(key))]
  later.shownFirstWindowKeys = shownFirstWindowKeys
  // Exchange two windows (by window index); either may be a surface.
  const swapWindows = useStableEvent((a: number, b: number) => {
    const keyA = windowItems[a] ? windowItemKey(windowItems[a]!) : null
    const keyB = windowItems[b] ? windowItemKey(windowItems[b]!) : null
    if (!keyA || !keyB || keyA === keyB) return
    checkpointWindowLayout()
    const base = shownFirstWindowKeys()
    applyWindowOrder(swapWindowSlots(base, base.indexOf(keyA), base.indexOf(keyB)))
  })
  // A surface window dragged by its title: the middle of another window swaps
  // the two, an edge puts it beside that window, the reader cannot take it.
  const dropSurfaceWindow = useStableEvent(
    (fromPane: number, target: { zone: WindowDropZone | null; pane: number | null; insert: WindowDropZone | null }, point?: { x: number; y: number }) => {
      if (target.pane === null) {
        // Only a session can be in the reader; a surface let go over it floats there.
        const moving = windowItems[fromPane]
        if (target.zone && point && moving?.kind === 'surface') floatSurfaceAt(moving.surface, point)
        return
      }
      if (target.pane === fromPane) return
      if (!target.insert) {
        swapWindows(fromPane, target.pane)
        setSplitFocusIndex(target.pane)
        return
      }
      const moving = windowItems[fromPane]
      const anchor = windowItems[target.pane]
      if (!moving || !anchor) return
      checkpointWindowLayout()
      const before = target.insert === 'left' || target.insert === 'top'
      applyWindowOrder(moveWindowBeside(shownFirstWindowKeys(), windowItemKey(moving), windowItemKey(anchor), before))
      pendingSurfaceFocusRef.current = moving.kind === 'surface' ? moving.surface : null
    },
  )
  // A session dropped on a surface window: a session already in a pane trades
  // places with it; one from the rail or a tab becomes a pane beside it.
  const dropSessionOnSurfaceWindow = useStableEvent((session: Session, index: number, edge: WindowDropZone | null, fromPane: number | null) =>
    runDropSessionOnSurfaceWindow(
      {
        isolatedView: engineeringLayout.active,
        windowItems,
        swapWindows,
        checkpointWindowLayout,
        applyWindowOrder,
        shownFirstWindowKeys,
        splitPinnedKeys,
        splitPaneCount,
        splitArrangement,
        splitOrientation,
        splitReaderLast,
        stackedSplit,
        showNotice,
        setOpenTabSessions,
        setWindowArrangement,
        applySplitOrientation,
        setSplitPaneCount,
        setWindowOrder,
        setSplitPinnedKeys,
      },
      session,
      index,
      edge,
      fromPane,
    ),
  )

  const findFrame = useMemo(() => createCachedLookup(renderer.root), [renderer])
  const rectOf = (id: string) => {
    // A popover tab holds the reader's place, so the reader's frame is the tab's
    // (the transcript behind it is hidden and has no size of its own).
    const box = findFrame(id === 'transcript-reader' && shownPopoverTab ? 'popover-tab-frame' : id) as unknown as {
      x: number
      y: number
      width: number
      height: number
    } | null
    return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
  }
  // The same rectangle in the body's coordinates, for drawing an overlay over it.
  const bodyRect = <R extends { x: number; y: number }>(rect: R | null): R | null =>
    rect ? { ...rect, x: rect.x - bodyOrigin.x, y: rect.y - bodyOrigin.y } : null
  const bodyRectOf = (id: string) => bodyRect(rectOf(id))
  const bodyWindowAreaRect = () => bodyRect(windowAreaRect())
  const inside = (rect: { x: number; y: number; width: number; height: number }, point: { x: number; y: number }) =>
    point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height
  const {
    dropTargetAt,
    windowAreaRect,
    dropSessionInWindow,
    floatSurfaceAt,
    nestedDropPlan,
    applyNestedDrop,
    readNestedDragPreview,
    readProjectedWindowGeometry,
  } = useDropTargetAtGroup({
    visibleSplitPaneCount,
    renderer,
    rectOf,
    inside,
    windowAreaRef,
    checkpointWindowLayout,
    selectTabSession,
    selectSidebarSession,
    splitFocusIndex,
    windowItems,
    hasPrimaryFrame,
    floatWindowKey,
    setFloatingWindow,
    windowZoom,
    fullscreenMode,
    orderedWindowKeys,
    fittedWindowKeys,
    windowItemKey,
    fittedWindows,
    readerAreaWidth,
    windowAreaHeight,
    splitOrientation,
    splitReaderLast,
    reconciledSplitTree,
    windowStackFor,
    shownPopoverTab,
    splitTreeLimits,
    showNotice,
    openTabByKey,
    setOpenTabSessions,
    setWindowStacks,
    liveWindowStacks,
    floatingKey,
    commitWindowKeys,
    setOverviewPendingTarget,
    sessionDragCell,
    windowPickerOpen,
    windowLayoutPreviewCell,
    primaryLeaf,
    splitArrangement,
    splitPaneCount,
    splitReaderShare,
    splitSecondaryShare,
    splitBottomShare,
    splitWeights,
    windowSurfaces,
    floatingWindow,
    selectedSessionKey,
    pinIndexOfWindow,
    splitPinnedKeys,
    savedWindowLayoutsCell,
    sessions,
    openTabSessions,
    surfaceRestorable,
    planPaneArrangement,
    windowBudgetHeight,
  })
  later.dropSessionInWindow = dropSessionInWindow

  splitPaneActionsRef.current = {
    close: (paneIndex) => closeSplitPane(paneIndex),
    promote: (session) => {
      const index = windowItems.findIndex((item) => item.kind === 'session' && sessionKey(item.session) === sessionKey(session))
      if (index >= 0) later.toggleWindowZoom(index)
    },
    loadEarlier: (session, direction) =>
      loadEarlierHistory({ loader, refreshSelectedSessionDetail, selectedSession, sessionDetailMtimeRef, showNotice }, session, direction),
    fullscreen: () => toggleFullscreenMode(),
    sessionMenu: (session, source, point, paneIndex) => openSessionMenu(session, source, point, paneIndex),
  }
  sessionDragImplRef.current = {
    press: (session, fromPane, event, onClick) => {
      // A floating window's title moves the window rather than dragging its session.
      if (fromPane === FLOATING_PANE_INDEX) {
        startFloatGesture('move', event)
        return
      }
      sessionPressRef.current = { session, fromPane, x: event.x, y: event.y, dragging: false, onClick }
      setSessionPressing(true)
    },
    pressStripTab: (session, event, onClick) => {
      sessionPressRef.current = { session, fromPane: null, x: event.x, y: event.y, dragging: false, onClick, strip: true }
      setSessionPressing(true)
    },
    pressSurface: (surface, fromPane, event) => {
      sessionPressRef.current = { session: null, surface, fromPane, x: event.x, y: event.y, dragging: false }
      setSessionPressing(true)
    },
    pressTab: (key, fromPane, event, onClick) => {
      sessionPressRef.current = { session: null, tab: key, fromPane, x: event.x, y: event.y, dragging: false, onClick }
      setSessionPressing(true)
    },
    pressReader: (session, event) => {
      sessionPressRef.current = { session, reader: true, fromPane: null, x: event.x, y: event.y, dragging: false }
      setSessionPressing(true)
    },
    move: (event) => {
      const press = sessionPressRef.current
      if (!press) return
      // Two cells of travel make it a drag, so a slightly shaky click is still a click.
      if (!press.dragging && Math.abs(event.x - press.x) + Math.abs(event.y - press.y) < 2) return
      press.dragging = true
      // Along the strip a tab reorders live, as Chrome's do; off it, it drags onto the windows.
      const strip = press.strip ? tabSelectRef.current : null
      if (strip && press.session && event.y === strip.y) {
        setSessionDrag(null)
        const index = tabIndexAt(strip, event.x)
        const target = index === null ? null : visibleTabSessions[pinnedRowCount + index]
        if (target && sessionKey(target) !== sessionKey(press.session)) moveSessionTabTo(press.session, target)
        return
      }
      const target = dropTargetAt(event)
      setSessionDrag({
        session: press.session,
        surface: press.surface,
        tab: press.tab,
        reader: press.reader,
        fromPane: press.fromPane,
        ...target,
        x: event.x,
        y: event.y,
      })
    },
    release: (event) => {
      const press = sessionPressRef.current
      sessionPressRef.current = null
      setSessionPressing(false)
      if (!press) return
      if (!press.dragging) {
        press.onClick?.()
        return
      }
      setSessionDrag(null)
      if (press.strip && tabSelectRef.current && event.y === tabSelectRef.current.y) return
      const target = dropTargetAt(event)
      const targetKey = target.pane !== null && windowItems[target.pane] ? windowItemKey(windowItems[target.pane]!) : null
      const movingKey = press.tab ?? (press.session ? sessionKey(press.session) : press.surface ? surfaceWindowKey(press.surface) : null)
      const sameFrame = (key: string | null) => key !== null && movingKey !== null && (key === movingKey || Boolean(windowStackFor(key)?.includes(movingKey)))
      if (press.reader && movingKey) {
        const edge = target.pane === null ? target.zone : target.insert
        if (edge && edge !== 'center' && !target.title) applyNestedDrop(movingKey, target, press.session ?? undefined)
        else if (targetKey) tabWindowOnto(movingKey, targetKey, press.session ?? undefined)
        return
      }
      const primaryKey = shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : null
      if (movingKey && primaryKey && target.pane === null && target.zone === 'center') {
        tabWindowOnto(movingKey, primaryKey, press.session ?? undefined)
        return
      }
      const edge = target.pane === null ? target.zone : target.insert
      if (movingKey && edge && edge !== 'center' && !target.title) {
        applyNestedDrop(movingKey, target, press.session ?? undefined)
        return
      }
      if (movingKey && targetKey && !target.insert) {
        if (!sameFrame(targetKey)) tabWindowOnto(movingKey, targetKey, press.session ?? undefined)
        return
      }
      // A tab dragged out of its strip: onto another window it joins that
      // window's tabs, anywhere else it becomes a window of its own.
      if (press.tab) {
        if (sameFrame(targetKey)) return
        if (targetKey) tabWindowOnto(press.tab, targetKey)
        else breakOutWindowTab(press.tab)
        return
      }
      // Onto a window's title row: a tab of that window.
      if (target.title && targetKey && movingKey) {
        if (!sameFrame(targetKey)) tabWindowOnto(movingKey, targetKey, press.session ?? undefined)
        return
      }
      if (!press.session) {
        if (press.surface && press.fromPane !== null) dropSurfaceWindow(press.fromPane, target, event)
        return
      }
      if (target.pane !== null && windowItems[target.pane]?.kind === 'surface') {
        dropSessionOnSurfaceWindow(press.session, target.pane, target.insert, press.fromPane)
        return
      }
      if (target.pane !== null && target.insert) insertSessionBesidePane(press.session, target.pane, target.insert)
      else if (target.pane !== null) dropSessionOnPane(press.session, target.pane, press.fromPane)
      else if (target.zone) dropSessionInWindow(press.session, target.zone, press.fromPane)
    },
  }
  const dragSplitDividerGroup = useDragSplitDividerGroup({
    splitDividerPointCell,
    checkpointWindowLayout,
    windowAreaRect,
    setSplitDividerPoint,
    splitDividerDraggingCell,
    fittedWindows,
    rectOf,
    setSplitWeights,
    splitSecondaryShare,
    setSplitSecondaryShare,
    stackedSplit,
    splitReaderLast,
    splitReaderShare,
    setSplitReaderShare,
    setSplitDividerDragging,
    splitArrangement,
    splitBottomShare,
    splitWeights,
    splitPaneCount,
    applySplitPaneCount,
    splitCandidateSessions,
    showNotice,
    splitOrientation,
    setSplitOrientation,
    setError,
    reconciledSplitTree,
    splitFocusIndex,
    setWindowSplitTree,
  })
  const { applySplitOrientation } = dragSplitDividerGroup
  later.applySplitOrientation = applySplitOrientation

  return {
    ...dragSplitDividerGroup,
    moveSurfaceToPanel,
    cycleWindowLayout,
    setWindowPickerKeyHandler,
    applyWindowLayout,
    commitWindowKeys,
    windowKeyTitle,
    activateWindowTab,
    stepWindowTab,
    closeWindowTab,
    breakOutWindowTab,
    tabFocusedWindow,
    floatWindowKey,
    dockFloatingWindow,
    closeFloatingWindow,
    toggleFloatingFocused,
    floatNewShell,
    startFloatGesture,
    floatDockHintCell,
    moveFloatGesture,
    endFloatGesture,
    cancelPointerGesture,
    shownFirstWindowKeys,
    rectOf,
    bodyRect,
    bodyRectOf,
    bodyWindowAreaRect,
    dropSessionInWindow,
    readNestedDragPreview,
    readProjectedWindowGeometry,
  } as const
}
