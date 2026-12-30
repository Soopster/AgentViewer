/** @jsxImportSource @opentui/react */
// Moving focus between windows, resizing and zooming them.
import { useStableEvent } from '../../useStableEvent'
import { runResizeSplitReader, runResizeFocusedWindow, runSwapWindowInDirection, runCycleSplitPaneSession, runPickWindowTarget } from '../actions/windows'
import { surfaceWindowKey, isSurfaceWindowKey, surfaceIdOfKey } from '../../windowOrder'
import { FLOATING_PANE_INDEX } from '../layoutConstants'
import { sessionKey } from '../sessionList'
import { useEffect } from 'react'
import { pinFor, findPopoverWindow } from '../../popoverWindows'
import { runWindowSurfaceFocusEffect } from '../effects/windows'
import { updateSplitRatio } from '../../windowSplitTree'
import { SPLIT_SHARE_EVEN, SPLIT_SHARE_STEP } from '../../splitPaneState'
import { writeTuiWindowArrangement } from '../../../../lib/tui/service'
import { type WindowDirection, windowInDirection } from '../../windowLayout'
import type { Session } from '../../../../lib/types'
import { formatSessionTitle } from '../../../format'
import { nextWindowNeedingAttention } from '../../windowAttention'
import type { BroadcastDelivery } from '../../windowBroadcast'
import { providerHasFastMode } from '../../../../lib/fastMode'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { SessionActions } from './sessionActions'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { SurfaceWindows } from './surfaces'
import type { PluginHost } from './pluginCommands'
import type { WindowMoves } from './arrangement'
import type { Later } from './later'

export type WindowFocus = ReturnType<typeof useWindowFocus>

export function useWindowFocus({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  composer,
  geometry,
  sessionActions,
  position,
  presentation,
  layouts,
  surfaces,
  pluginCommands,
  arrangement,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  composer: ComposerModel
  geometry: WindowGeometry
  sessionActions: SessionActions
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  surfaces: SurfaceWindows
  pluginCommands: PluginHost
  arrangement: WindowMoves
  later: Later
}) {
  const { selectedSessionKey, setComposerPaneTargetKey } = props
  const {
    setWorkspaceHasSession,
    windowPresentation,
    setWindowPresentation,
    presentationResolverRef,
    splitPaneCount,
    splitPinnedKeys,
    setSplitPinnedKeys,
    splitOrientation,
    splitReaderShare,
    setSplitReaderShare,
    splitArrangement,
    splitReaderLast,
    setWindowSplitTree,
    watchedCoordinator,
    setWindowSwitcherOpen,
    windowSurfacePeek,
    setWindowSurfacePeek,
    windowSurfaces,
    windowSurfaceMeta,
    popoverTabs,
    shownPopoverTab,
    engineeringLayout,
    pendingSurfaceFocusRef,
    setWindowOrder,
    parkedWindowKeysRef,
    setWindowZoom,
    splitSecondaryShare,
    setSplitSecondaryShare,
    splitBottomShare,
    splitWeights,
    setSplitWeights,
    splitFocusIndex,
    setSplitFocusIndex,
  } = shell
  const { setSurfacePanelFocused, setSelectedSessionKey } = selection
  const {
    setError,
    setFocusedPane,
    pluginOverlay,
    attentionOpen,
    fileHistoryPath,
    composerSessions,
    setComposerActive,
    tuiEffortCell,
    tuiPermissionModeByKeyCell,
    tuiCodexApprovalByKeyCell,
    tuiAddedDirsByKeyCell,
    tuiCodexModeByKeyCell,
    tuiCopilotPermissionModeByKeyCell,
    tuiCopilotContextTierByKeyCell,
    tuiCopilotModeCell,
    tuiOpenCodeAgentCell,
    tuiModelOverrideCell,
    openTabSessions,
    setOpenTabSessions,
    teammatesOpen,
    windowedPopoverKinds,
  } = interaction
  const { showRail, workspaceReaderSession, selectedSession, hasPrimaryFrame } = lifecycle
  const { composerTargetSessionIdentity } = attention
  const { splitCandidateSessions, windowZoom } = composer
  const {
    reconciledSplitTree,
    popoverHostSlot,
    treeGeometry,
    fittedWindows,
    arrangedLayout,
    arrangedVisible,
    visibleSplitPaneCount,
    windowItems,
    floatingKey,
    floatingItem,
    windowStackFor,
    pinIndexOfWindow,
    splitPaneSessions,
    lastFocusedSplitPaneRef,
    selectedWindowIndex,
    windowTargets,
    focusedWindowKey,
    badgeForWindow,
  } = geometry
  const { selectTabSession, openDiagnostics } = sessionActions
  const { promotePreviewToTab, showNotice } = position
  const { presentationReturnFocus, restoreWindowPresentation, presentWindow, checkpointWindowLayout } = presentation
  const { currentPaneTree } = layouts
  const { closeSurfaceWindow, setPopoverOpen, openPopoverKind, readerPin, openPopoverWindow, showPopoverTab } = surfaces
  const { runPluginCommandId } = pluginCommands
  const { activateWindowTab, rectOf } = arrangement

  const resizeSplitReader = useStableEvent((direction: 1 | -1 | 0) =>
    runResizeSplitReader(
      {
        isolatedView: engineeringLayout.active,
        reconciledSplitTree,
        checkpointWindowLayout,
        setWindowSplitTree,
        resizeTreeWindow: later.resizeTreeWindow,
        visibleSplitPaneCount,
        showNotice,
        splitReaderShare,
        setSplitReaderShare,
        setError,
        splitOrientation,
      },
      direction,
    ),
  )

  // ── Split pane focus ───────────────────────────────────────────────────────
  // Focus is a third keyboard owner alongside the sidebar and the reader. It is
  // an index rather than a session key so a pane keeps focus when its pinned
  // session changes under it (⌃B n).
  const focusSplitPane = useStableEvent((paneIndex: number) => {
    const nextTarget = paneIndex === popoverHostSlot && shownPopoverTab ? surfaceWindowKey(shownPopoverTab) : presentationResolverRef.current(paneIndex)
    if (windowPresentation && nextTarget) {
      setWindowPresentation({ ...windowPresentation, target: nextTarget })
      if (isSurfaceWindowKey(nextTarget)) setComposerActive(false)
    }
    // The window a popover tab took shows the tab: focusing it focuses the tab.
    if (paneIndex >= 0 && paneIndex === popoverHostSlot) {
      setWindowSurfacePeek(null)
      setSplitFocusIndex(null)
      setFocusedPane('messages')
      return
    }
    if (paneIndex < 0 || (paneIndex >= visibleSplitPaneCount && !(paneIndex === FLOATING_PANE_INDEX && floatingKey))) return
    setWindowSurfacePeek(null)
    lastFocusedSplitPaneRef.current = paneIndex
    setSplitFocusIndex(paneIndex)
    const focused = paneIndex === FLOATING_PANE_INDEX ? floatingItem : windowItems[paneIndex]
    if (focused?.kind === 'session') {
      const key = sessionKey(focused.session)
      setWorkspaceHasSession(true)
      setComposerPaneTargetKey(key)
      setSelectedSessionKey(key)
      // Entering a previewed session's window keeps it: it becomes a tab.
      setOpenTabSessions((current) => (current.some((tab) => sessionKey(tab) === key) ? current : [...current, focused.session]))
    }
    // The reader keeps its own cursor, but the sidebar must not look focused
    // while a pane owns the keys.
    setFocusedPane('messages')
  })
  later.focusSplitPane = focusSplitPane

  const focusReaderFromSplit = useStableEvent(() => {
    setWindowSurfacePeek(null)
    if (!hasPrimaryFrame && selectedWindowIndex === FLOATING_PANE_INDEX) {
      focusSplitPane(FLOATING_PANE_INDEX)
      return
    }
    if (!hasPrimaryFrame && windowItems.length) {
      focusSplitPane(Math.max(selectedWindowIndex, 0))
      return
    }
    setSplitFocusIndex(null)
  })
  later.focusReaderFromSplit = focusReaderFromSplit

  // Every visible window participates, including a floating window and a tool tab.
  const cycleSplitFocus = useStableEvent((direction: 1 | -1) => {
    const stops: Array<number | null> = [
      ...(hasPrimaryFrame ? [null] : []),
      ...Array.from({ length: visibleSplitPaneCount }, (_, index) => index).filter((index) => index !== popoverHostSlot),
      ...(floatingKey ? [FLOATING_PANE_INDEX] : []),
    ]
    if (!stops.length) {
      showNotice('info', 'No windows open')
      return
    }
    const current = stops.indexOf(splitFocusIndex)
    const start = current < 0 ? (direction === 1 ? -1 : 0) : current
    const next = stops[(start + direction + stops.length) % stops.length]!
    if (next === null) {
      if (windowPresentation && shownPopoverTab) setWindowPresentation({ ...windowPresentation, target: surfaceWindowKey(shownPopoverTab) })
      setWindowSurfacePeek(null)
      setSplitFocusIndex(null)
      setFocusedPane('messages')
    } else focusSplitPane(next)
  })
  // Tab moves between the rail and the transcript, as it always did from the
  // reader; ⌃B o cycles windows. Without a rail it cycles windows.
  const tabFromSplitPane = useStableEvent(() => {
    if (showRail) {
      setSplitFocusIndex(null)
      setFocusedPane('sessions')
      return
    }
    cycleSplitFocus(1)
  })
  // The rail's Tab returns to the reader, or to a pane when it is closed.
  const tabFromRail = useStableEvent(() => {
    if (floatingKey && (lastFocusedSplitPaneRef.current === FLOATING_PANE_INDEX || (!hasPrimaryFrame && !windowItems.length))) {
      focusSplitPane(FLOATING_PANE_INDEX)
      return
    }
    if (!hasPrimaryFrame && windowItems.length) {
      focusSplitPane(Math.min(lastFocusedSplitPaneRef.current, windowItems.length - 1))
      return
    }
    promotePreviewToTab()
    setFocusedPane('messages')
  })

  // Opening a popover that already has a window for this pin goes to the window:
  // a singleton must not exist twice, and two copies of one view is a surprise.
  useEffect(() => {
    const kind = openPopoverKind()
    if (!kind) return
    const parked = [...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)
    const pin = pinFor(kind, readerPin())
    const tab = findPopoverWindow(popoverTabs, windowSurfaceMeta, kind, pin)
    if (tab) {
      setPopoverOpen(kind, false)
      showPopoverTab(tab)
      return
    }
    if (!findPopoverWindow([...windowSurfaces, ...parked], windowSurfaceMeta, kind, pin)) return
    openPopoverWindow(kind, pin)
  }, [pluginOverlay, attentionOpen, fileHistoryPath])
  // Closed from inside its window (D, ⌃C, the panel's own close): the window goes too.
  useEffect(() => {
    if (!teammatesOpen && windowedPopoverKinds.has('teammates')) closeSurfaceWindow('teammates')
  }, [teammatesOpen, windowSurfaces])

  // A surface window just opened takes focus once it has a place in the layout.
  useEffect(() =>
    runWindowSurfaceFocusEffect({
      pendingSurfaceFocusRef,
      windowItems,
      windowSurfaces,
      setWindowSurfacePeek,
      setSplitFocusIndex,
      setSurfacePanelFocused,
      showNotice,
      setWindowZoom: windowPresentation ? () => {} : setWindowZoom,
    }),
  )

  // A zoom ends when the window it names goes away.
  useEffect(() => {
    if (!windowPresentation) return
    if (windowZoom === null) {
      // The target closed. Keep the close operation's nearest surviving focus.
      setWindowPresentation(null)
      presentationReturnFocus.current = null
      return
    }
    const index = windowZoom === 'reader' ? null : windowZoom
    if (splitFocusIndex !== index) setSplitFocusIndex(index)
  }, [windowPresentation?.target, windowZoom])

  const toggleWindowZoom = useStableEvent((target: number | null = splitFocusIndex) => {
    if (windowSurfacePeek) {
      setWindowSurfacePeek(null)
      setSplitFocusIndex(null)
      return
    }
    if (windowPresentation) {
      restoreWindowPresentation()
      return
    }
    presentWindow('zoom', presentationResolverRef.current(target))
  })
  later.toggleWindowZoom = toggleWindowZoom

  // ⌃B +/-: the second divider, from the keyboard.
  const resizeSecondaryDivider = useStableEvent((direction: 1 | -1) => {
    if (reconciledSplitTree && treeGeometry) {
      const divider = treeGeometry.dividers.find((entry) => entry.axis === 'y')
      if (!divider) {
        showNotice('info', 'This layout has no horizontal divider')
        return
      }
      const extent = divider.rect.height
      const first = Math.max(divider.minFirst, Math.min(extent - divider.minSecond, divider.firstExtent + direction * 2))
      if (first === divider.firstExtent) {
        showNotice('info', 'The neighbouring pane is at its minimum height')
        return
      }
      checkpointWindowLayout()
      setWindowSplitTree({ ...reconciledSplitTree, root: updateSplitRatio(reconciledSplitTree.root, divider.path, first / extent) })
      return
    }
    checkpointWindowLayout()
    if (!arrangedVisible || splitArrangement !== 'grid' || !arrangedLayout?.secondary) {
      showNotice('info', "No row split here · it is the grid's · a pane resizes in its row or column with ⌃B [ ]")
      return
    }
    const base = splitSecondaryShare === SPLIT_SHARE_EVEN ? 0.5 : splitSecondaryShare
    const next = Math.min(0.8, Math.max(0.2, Math.round((base + direction * SPLIT_SHARE_STEP) * 100) / 100))
    setSplitSecondaryShare(next)
    if (!engineeringLayout.active)
      void writeTuiWindowArrangement({
        arrangement: splitArrangement,
        readerLast: splitReaderLast,
        secondaryShare: next,
        bottomShare: splitBottomShare,
        weights: splitWeights,
      }).catch(() => {})
    showNotice('info', `Top row ${Math.round(next * 100)}% of the height`)
  })

  // ⌃B [ ]: shrink or grow the focused pane within its row or column, against its neighbour.
  const resizeFocusedWindow = useStableEvent((direction: 1 | -1, focus: number | null = splitFocusIndex) =>
    runResizeFocusedWindow(
      {
        isolatedView: engineeringLayout.active,
        splitFocusIndex,
        reconciledSplitTree,
        resizeTreeWindow: later.resizeTreeWindow,
        fittedWindows,
        showNotice,
        checkpointWindowLayout,
        splitWeights,
        setSplitWeights,
        splitArrangement,
        splitReaderLast,
        splitSecondaryShare,
        splitBottomShare,
      },
      direction,
      focus,
    ),
  )

  // ⌃B ⇧arrows: swap the focused window with the one that way; focus moves with it.
  const swapWindowInDirection = useStableEvent((direction: WindowDirection, target: number | null = splitFocusIndex) =>
    runSwapWindowInDirection(
      {
        isolatedView: engineeringLayout.active,
        splitFocusIndex,
        checkpointWindowLayout,
        visibleSplitPaneCount,
        showNotice,
        rectOf,
        setWindowSplitTree,
        currentPaneTree,
        focusReaderFromSplit,
        focusSplitPane,
      },
      direction,
      target,
    ),
  )

  // ⌃B arrows: the window in that direction, by where the frames actually are.
  const focusWindowInDirection = useStableEvent((direction: WindowDirection) => {
    if (visibleSplitPaneCount === 0) {
      showNotice('error', 'No split panes open (⌃B % to split)')
      return
    }
    const windows: Array<{ id: number | null; rect: { x: number; y: number; width: number; height: number } }> = []
    const reader = rectOf('transcript-reader')
    if (reader) windows.push({ id: null, rect: reader })
    for (let index = 0; index < visibleSplitPaneCount; index += 1) {
      const pane = rectOf(`split-pane:${index}`)
      if (pane) windows.push({ id: index, rect: pane })
    }
    // The reader goes in as -1: the helper answers null for "nothing that way".
    const found = windowInDirection(
      windows.map((window) => ({ id: window.id ?? -1, rect: window.rect })),
      splitFocusIndex ?? -1,
      direction,
    )
    const next = found === -1 ? null : found
    if (found === null) {
      showNotice('info', `No window ${direction === 'up' ? 'above' : direction === 'down' ? 'below' : `to the ${direction}`}`)
      return
    }
    if (next === null) focusReaderFromSplit()
    else focusSplitPane(next)
  })

  // ⌃B ; — flip between the reader and the pane you were last in.

  // Aim the composer at a pane's session. The override is explicit (not implied
  // by focus) so a send can never be misdirected by where the cursor happens to
  // be; it clears when the composer closes.
  const composeToSplitPaneSession = useStableEvent((target: Session) => {
    const retargeted = sessionKey(target) !== composerTargetSessionIdentity
    setComposerPaneTargetKey(sessionKey(target))
    setComposerActive(true)
    // Said only when it changes where the composer sends.
    if (retargeted) showNotice('info', `Composer → ${formatSessionTitle(target)}`)
  })

  // Session-scoped overlays, opened for a pane. Git is cwd-scoped and
  // diagnostics takes a target.
  const openSplitPaneOverlay = useStableEvent((kind: 'git' | 'diagnostics', target: Session | null) => {
    if (!target) return
    if (kind === 'git') {
      runPluginCommandId('git')
      return
    }
    openDiagnostics(target)
  })

  // Promote the focused pane's session to the active tab. The pin reconciler
  // then hands that pane the session the reader just left, so the pair swaps
  // rather than both showing the same transcript.
  const openFocusedSplitPane = useStableEvent(() => {
    toggleWindowZoom(splitFocusIndex)
  })

  // Advance the FOCUSED pane (or the first, from the reader) to the next tab no
  // pane is already showing. Only that pane moves — the others keep their
  // pinned sessions, so cycling reads as "flip through the rest" instead of
  // scrambling every pane.
  const cycleSplitPaneSession = useStableEvent(() =>
    runCycleSplitPaneSession({
      isolatedView: engineeringLayout.active,
      checkpointWindowLayout,
      splitPaneCount,
      showNotice,
      splitCandidateSessions,
      splitFocusIndex,
      pinIndexOfWindow,
      setSplitPinnedKeys: (action) => {
        const next = typeof action === 'function' ? action(splitPinnedKeys) : action
        const pin = splitFocusIndex === null ? 0 : pinIndexOfWindow(splitFocusIndex)
        if (windowPresentation && next[pin] && next[pin] !== splitPinnedKeys[pin]) setWindowPresentation({ ...windowPresentation, target: next[pin]! })
        setSplitPinnedKeys(next)
      },
    }),
  )

  const jumpToNextWindowAttention = useStableEvent(() => {
    const order = [...(selectedSessionKey ? [selectedSessionKey] : []), ...splitPinnedKeys]
    const target = nextWindowNeedingAttention(order, focusedWindowKey, (key) => Boolean(badgeForWindow(key)))
    if (!target) {
      showNotice('info', 'No windows need attention')
      return
    }
    pickWindowTarget(target)
  })

  const pickWindowTarget = useStableEvent((key: string) => {
    const fallbackSessions = [...openTabSessions, ...(workspaceReaderSession ? [workspaceReaderSession] : [])]
    if (windowPresentation && (windowTargets.some((target) => target.key === key) || fallbackSessions.some((session) => sessionKey(session) === key)))
      setWindowPresentation({ ...windowPresentation, target: key })
    runPickWindowTarget(
      {
        isolatedView: engineeringLayout.active,
        windowTargets,
        fallbackSessions,
        showNotice,
        floatingKey,
        setWindowSwitcherOpen,
        setFocusedPane,
        setSplitFocusIndex,
        parkedWindowKeysRef,
        windowStackFor,
        activateWindowTab,
        pendingSurfaceFocusRef,
        popoverTabs,
        showPopoverTab,
        setWindowZoom: windowPresentation ? () => {} : setWindowZoom,
        setWindowSurfacePeek,
        setSurfacePanelFocused,
        windowItems,
        focusSplitPane,
        splitPinnedKeys,
        watchedCoordinator,
        splitPaneSessions,
        selectedSessionKey,
        checkpointWindowLayout,
        setSplitPinnedKeys,
        setWindowOrder,
        selectedSession,
        setOpenTabSessions,
        selectTabSession,
        focusReaderFromSplit,
      },
      key,
    )
  })
  later.pickWindowTarget = pickWindowTarget
  const sendBroadcastPrompt = useStableEvent(async (session: Session, text: string, requestId: string): Promise<BroadcastDelivery> => {
    const tuiPermissionModeByKey = tuiPermissionModeByKeyCell.get(),
      tuiCopilotPermissionModeByKey = tuiCopilotPermissionModeByKeyCell.get(),
      tuiModelOverride = tuiModelOverrideCell.get(),
      tuiEffort = tuiEffortCell.get(),
      tuiAddedDirsByKey = tuiAddedDirsByKeyCell.get(),
      tuiCodexModeByKey = tuiCodexModeByKeyCell.get(),
      tuiCodexApprovalByKey = tuiCodexApprovalByKeyCell.get(),
      tuiOpenCodeAgent = tuiOpenCodeAgentCell.get(),
      tuiCopilotMode = tuiCopilotModeCell.get(),
      tuiCopilotContextTierByKey = tuiCopilotContextTierByKeyCell.get()
    const key = sessionKey(session)
    const permissionMode =
      session.provider === 'claude'
        ? (tuiPermissionModeByKey[key] ?? 'auto')
        : session.provider === 'copilot'
          ? (tuiCopilotPermissionModeByKey[key] ?? 'off')
          : undefined
    const { sendWindowBroadcastPrompt } = await import('../../windowBroadcastDelivery')
    return sendWindowBroadcastPrompt(session, text, requestId, {
      model: tuiModelOverride[key] || undefined,
      effort: tuiEffort === 'auto' ? undefined : tuiEffort,
      permissionMode,
      manualPermissions:
        session.provider === 'copilot' || (session.provider === 'claude' && permissionMode !== 'bypassPermissions' && permissionMode !== 'plan')
          ? true
          : undefined,
      additionalDirectories: session.provider === 'claude' ? tuiAddedDirsByKey[key] : undefined,
      collaborationMode: session.provider === 'codex' ? tuiCodexModeByKey[key] : undefined,
      approvalPolicy: session.provider === 'codex' && tuiCodexApprovalByKey[key] !== 'auto' ? tuiCodexApprovalByKey[key] : undefined,
      agent: session.provider === 'opencode' ? tuiOpenCodeAgent || undefined : undefined,
      mode: session.provider === 'copilot' ? tuiCopilotMode : undefined,
      contextTier: session.provider === 'copilot' && tuiCopilotContextTierByKey[key] !== 'default' ? tuiCopilotContextTierByKey[key] : undefined,
      fastMode: providerHasFastMode(session.provider) && composerSessions.get(key, 'fastMode', false) ? true : undefined,
    })
  })

  return {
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
    sendBroadcastPrompt,
  } as const
}
