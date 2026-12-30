/** @jsxImportSource @opentui/react */
// Undo, closed windows, panes, tabs and saved layouts.
import { useStableEvent } from '../../useStableEvent'
import { type WindowSplitTree, splitTreeFromRects } from '../../windowSplitTree'
import { windowLayoutRects, type WindowArrangement } from '../../windowLayout'
import { useWorkspaceCell } from '../../workspaceContext'
import { runReopenClosedWindow, runApplySplitPaneCount, runCloseSplitPane, runApplySavedWindowLayout } from '../actions/windows'
import type { SplitPaneOrientation } from '../../splitPaneState'
import { writeTuiWindowArrangement, interruptTuiSessionTurn, readTuiProtocolRun } from '../../../../lib/tui/service'
import type { Session } from '../../../../lib/types'
import { sessionKey } from '../sessionList'
import { moveTabKey, moveTabKeyTo } from '../../tabOrder'
import { readPinnedTabs, togglePinnedTabsRow, togglePinnedTab, readPinnedTabsRow } from '../../tabPinsStore'
import { useDistinctState } from '../../useDistinctState'
import { useEffect } from 'react'
import { transcriptText } from '../../transcriptTextWorkerClient'
import { writeClipboard } from '../clipboard'
import { openTranscriptInPager } from '../../transcriptPager'
import { resolve } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { fitText } from '../../textLayout'
import { formatSessionTitle } from '../../../format'
import type { ContextMenuItem } from '../../ContextMenu'
import { parseStoredSessionTags } from '../../../../lib/sessionTags'
import { runToggleSelectedSessionSettled } from '../actions/sessionData'
import { openExternalUrl } from '../../terminalBrowser'
import { getProviderCapabilities } from '../../../../lib/provider'
import { rewindCandidates } from '../../rewindTargets'
import { getContinueInCliCommand } from '../../../../lib/cliContinue'
import { listPluginCommands } from '../../../../lib/plugins/catalog'
import { isPluginEnabled } from '../../../../lib/plugins/enablement'
import type { WindowSurfaceId } from '../SplitTranscriptPane'
import { surfaceWindowKey } from '../../windowOrder'
import { WINDOW_SURFACE_TITLES, surfaceKindOf } from '../../windowSurfaceNames'
import { listSavedWindowLayouts, saveWindowLayout, describeSavedLayout, updateWindowLayout, deleteWindowLayout } from '../../windowLayoutStore'
import { keepEmpty } from '../collections'
import type { ProtocolRunSnapshot } from '../../../../lib/agentProtocol'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { AttentionState } from './attention'
import type { RailModel } from './rail'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { SidebarRows } from './sidebarRows'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { Later } from './later'

export type WindowLayouts = ReturnType<typeof useWindowLayouts>

export function useWindowLayouts({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  attention,
  rail,
  composer,
  geometry,
  views,
  sessionActions,
  creation,
  sidebarRows,
  position,
  presentation,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  attention: AttentionState
  rail: RailModel
  composer: ComposerModel
  geometry: WindowGeometry
  views: ViewSettings
  sessionActions: SessionActions
  creation: SessionCreation
  sidebarRows: SidebarRows
  position: ReaderPosition
  presentation: Presentation
  later: Later
}) {
  const { selectedSessionKey } = props
  const {
    setWorkspaceHasSession,
    renderer,
    density,
    splitPaneCount,
    setSplitPaneCount,
    splitPinnedKeys,
    setSplitPinnedKeys,
    splitOrientation,
    splitReaderShare,
    setSplitReaderShare,
    splitArrangement,
    setSplitArrangement,
    splitReaderLast,
    setSplitReaderLast,
    windowSplitTree,
    setWindowSplitTree,
    setCoordinatorWorkspace,
    coordinatorWorkspaceRunId,
    setCoordinatorWorkspaceRunId,
    windowPickerOpen,
    setWindowPickerOpen,
    setOverviewPendingTarget,
    setWindowSurfacePeek,
    windowLayoutRestoreRequestRef,
    savedWindowLayoutsCell,
    setSavedWindowLayouts,
    windowSurfaces,
    setWindowSurfaces,
    windowSurfaceMeta,
    setWindowSurfaceMeta,
    popoverTabs,
    setPopoverTabs,
    activePopoverTab,
    setActivePopoverTab,
    engineeringLayout,
    setWindowOrder,
    setWindowStacks,
    floatingWindow,
    setFloatingWindow,
    setContextMenu,
    setWindowZoom,
    splitSecondaryShare,
    setSplitSecondaryShare,
    splitBottomShare,
    setSplitBottomShare,
    splitWeights,
    setSplitWeights,
    splitFocusIndex,
    setSplitFocusIndex,
  } = shell
  const {
    showSettled,
    pendingInboxEditsRef,
    setSurfacePanelFocused,
    sessions,
    setSessions,
    showToolCalls,
    sidebarPinnedKeys,
    changeSessionInbox,
    toggleSidebarPin,
    setSelectedSessionKey,
  } = selection
  const {
    setError,
    setFocusedPane,
    setRenameSessionKey,
    setRenameDraft,
    setComposerActive,
    setComposerRewindItems,
    setComposerRewindIndex,
    openTabSessions,
    setOpenTabSessions,
    loader,
    selectedSessionKeyRef,
    teammatesOpen,
  } = interaction
  const { setWorkspaceReaderSession, clearClosedSession } = lifecycle
  const { composerTargetSession, sidebarSessionActivityCell } = attention
  const { openRailSession, gitRepoCwd } = rail
  const { mainContentHeight, readerAreaWidth, splitCandidateSessions, splitPinnedSessions, orderedWindowKeys } = composer
  const {
    reconciledSplitTree,
    windowAreaHeight,
    fittedWindows,
    windowItems,
    floatingKey,
    liveWindowStacks,
    windowStackFor,
    windowItemKey,
    pinIndexOfWindow,
    lastFocusedSplitPaneRef,
  } = geometry
  const { openModelPicker } = views
  const { closeSessionTab, selectTabSession, openTeammatesPanel } = sessionActions
  const { forkIntoNewSession } = creation
  const { renameModeRef } = sidebarRows
  const { showNotice } = position
  const { captureWindowLayout, windowHistoryCell, checkpointWindowLayout, restoreWindowSnapshot } = presentation

  later.checkpointWindowLayout = checkpointWindowLayout
  const undoWindowLayout = useStableEvent(() => {
    const windowHistory = windowHistoryCell.get()
    const previous = windowHistory.undo(captureWindowLayout())
    if (!previous) {
      showNotice('info', 'No window changes to undo')
      return
    }
    restoreWindowSnapshot(previous)
    showNotice('info', 'Window change undone · Ctrl+B U to redo')
  })
  const redoWindowLayout = useStableEvent(() => {
    const windowHistory = windowHistoryCell.get()
    const next = windowHistory.redo(captureWindowLayout())
    if (!next) {
      showNotice('info', 'No window changes to redo')
      return
    }
    restoreWindowSnapshot(next)
    showNotice('info', 'Window change redone')
  })
  const currentPaneTree = (): WindowSplitTree =>
    reconciledSplitTree ?? {
      keys: orderedWindowKeys,
      root: splitTreeFromRects(
        windowLayoutRects(fittedWindows, { width: readerAreaWidth, height: windowAreaHeight, orientation: splitOrientation, readerLast: splitReaderLast }).map(
          (rect, index) => ({ ...rect, slot: index - 1 }),
        ),
      ),
    }
  const closedWindowsCell = useWorkspaceCell<Array<{ key: string; snapshot: ReturnType<typeof captureWindowLayout> }>>('closedWindows', [], false),
    setClosedWindows = closedWindowsCell.set
  const rememberClosedWindow = useStableEvent((key: string) => {
    setClosedWindows((previous) => [...previous.slice(-19), { key, snapshot: captureWindowLayout() }])
  })
  later.rememberClosedWindow = rememberClosedWindow
  const reopenClosedWindow = useStableEvent(() =>
    runReopenClosedWindow({
      isolatedView: engineeringLayout.active,
      closedWindows: closedWindowsCell.get(),
      showNotice,
      orderedWindowKeys,
      liveWindowStacks,
      floatingKey,
      setClosedWindows,
      checkpointWindowLayout,
      setOpenTabSessions,
      setPopoverTabs,
      setWindowSurfaceMeta,
      setActivePopoverTab,
      setSplitFocusIndex,
      teammatesOpen,
      openTeammatesPanel,
      setWindowStacks,
      commitWindowKeys: later.commitWindowKeys,
      setFloatingWindow,
      setWindowSplitTree,
      setOverviewPendingTarget,
    }),
  )

  // Split panes are driven by a tmux-style prefix chord (⌃B then a command key),
  // so the reader's single-key namespace stays free. applySplitPaneCount is the
  // one writer of the count — it persists and narrates every change.
  const applySplitPaneCount = useStableEvent((next: number, label?: string, orientation?: SplitPaneOrientation) =>
    runApplySplitPaneCount(
      {
        isolatedView: engineeringLayout.active,
        checkpointWindowLayout,
        setSplitPaneCount,
        setError,
        windowSplitTree,
        showNotice,
        splitOrientation,
        mainContentHeight,
        readerAreaWidth,
        splitCandidateSessions,
        splitReaderShare,
      },
      next,
      label,
      orientation,
    ),
  )

  // tmux shape: % splits the focused frame right; " splits it below.
  // Existing branches retain their orientation, allowing mixed layouts.
  const addSplitPane = useStableEvent((orientation: SplitPaneOrientation) => later.splitFocusedWindow(orientation))

  const closeSplitPane = useStableEvent((paneIndex?: number) =>
    runCloseSplitPane(
      {
        isolatedView: engineeringLayout.active,
        splitFocusIndex,
        closeFloatingWindow: later.closeFloatingWindow,
        checkpointWindowLayout,
        splitPaneCount,
        showNotice,
        windowItems,
        windowStackFor,
        windowItemKey,
        closeWindowTab: later.closeWindowTab,
        pinIndexOfWindow,
        splitPinnedKeys,
        rememberClosedWindow,
        clearClosedSession,
        setSplitPinnedKeys,
        setSplitFocusIndex,
        lastFocusedSplitPaneRef,
        applySplitPaneCount,
      },
      paneIndex,
    ),
  )
  later.closeSplitPane = closeSplitPane

  // ── Window layouts ─────────────────────────────────────────────────────────
  const setWindowArrangement = useStableEvent((arrangement: WindowArrangement, readerLast: boolean) => {
    checkpointWindowLayout()
    setWindowSplitTree(null)
    setSplitArrangement(arrangement)
    setSplitReaderLast(readerLast)
    if (!engineeringLayout.active)
      void writeTuiWindowArrangement({
        arrangement,
        readerLast,
        secondaryShare: splitSecondaryShare,
        bottomShare: splitBottomShare,
        weights: splitWeights,
      }).catch(() => {})
  })

  // Ask for `wanted` panes from the open tabs; say so when there are not enough.

  // Tab manager: reorder within the pinned or unpinned group, and pin.
  const moveSessionTab = useStableEvent((session: Session, delta: -1 | 1) => {
    const key = sessionKey(session)
    setOpenTabSessions((current) => {
      const next = moveTabKey(current.map(sessionKey), key, delta, readPinnedTabs())
      if (next.every((entry, index) => entry === sessionKey(current[index]!))) return current
      const byKey = new Map(current.map((tab) => [sessionKey(tab), tab]))
      return next.map((entry) => byKey.get(entry)!)
    })
  })
  // A drag along the strip: the tab takes the dragged-over tab's place.
  const moveSessionTabTo = useStableEvent((session: Session, target: Session) => {
    setOpenTabSessions((current) => {
      const next = moveTabKeyTo(current.map(sessionKey), sessionKey(session), sessionKey(target), readPinnedTabs())
      if (next.every((entry, index) => entry === sessionKey(current[index]!))) return current
      const byKey = new Map(current.map((tab) => [sessionKey(tab), tab]))
      return next.map((entry) => byKey.get(entry)!)
    })
  })
  const openTabManagerFromStrip = useStableEvent(() => later.runPluginCommandId('tab-manager'))
  const toggleSessionTabsRow = useStableEvent((): boolean => {
    const on = togglePinnedTabsRow()
    showNotice('info', on ? 'Pinned tabs on their own row' : 'Pinned tabs back in the strip')
    return on
  })
  const toggleSessionTabPin = useStableEvent((session: Session): boolean => {
    const pinned = togglePinnedTab(sessionKey(session))
    showNotice('info', pinned ? 'Pinned tab' : 'Unpinned tab')
    return pinned
  })

  const [sessionMenuRequest, setSessionMenuRequest] = useDistinctState<{ key: string; action: string; ready?: boolean } | null>(null)
  const openSessionMenuDialog = useStableEvent((session: Session, action: string) => {
    selectTabSession(session)
    setSessionMenuRequest({ key: sessionKey(session), action })
  })
  const runDeferredSessionCommand = useStableEvent((id: string) => later.runPluginCommandId(id, composerTargetSession))
  useEffect(() => {
    if (!sessionMenuRequest) return
    if (!composerTargetSession || sessionKey(composerTargetSession) !== sessionMenuRequest.key) {
      if (sessionMenuRequest.ready) setSessionMenuRequest(null)
      return
    }
    if (!sessionMenuRequest.ready) {
      setSessionMenuRequest({ ...sessionMenuRequest, ready: true })
      return
    }
    setSessionMenuRequest(null)
    if (sessionMenuRequest.action === 'model') void openModelPicker()
    else runDeferredSessionCommand(sessionMenuRequest.action)
  }, [sessionMenuRequest, composerTargetSession, runDeferredSessionCommand, openModelPicker])
  const sessionMenuTranscript = useStableEvent(async (session: Session, action: 'copy' | 'export' | 'pager') => {
    try {
      const detail = await loader.read(session, density, showToolCalls, undefined)
      if (!detail.threadedMessages.length) {
        showNotice('info', 'Nothing to export yet')
        return
      }
      const text = await transcriptText(detail.threadedMessages)
      if (action === 'copy') {
        await writeClipboard(text, renderer)
        showNotice('info', 'Copied session transcript')
      } else if (action === 'pager') {
        const result = await openTranscriptInPager(renderer, text)
        if (!result.ok) showNotice('error', `Could not open ${result.command}: ${result.error}`)
      } else {
        const destination = resolve(session.cwd ?? process.cwd(), `conversation-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`)
        await writeFile(destination, text, 'utf8')
        showNotice('info', `Exported conversation to ${destination}`, 8000)
      }
    } catch (error) {
      showNotice('error', error instanceof Error ? error.message : 'Session transcript action failed')
    }
  })

  // What a right-click on a session offers, depending on where it is now.
  const openSessionMenu = useStableEvent((session: Session, source: 'rail' | 'tab' | 'pane', point: { x: number; y: number }, paneIndex?: number) => {
    const sidebarSessionActivity = sidebarSessionActivityCell.get()
    const key = sessionKey(session)
    if (source === 'pane') {
      later.openWindowControlMenu(paneIndex === undefined ? 'reader' : key, point)
      return
    }
    const title = fitText(formatSessionTitle(session), 34).trimEnd()
    const items: ContextMenuItem[] = []
    items.push(
      { label: 'Open session', run: () => (source === 'tab' ? selectTabSession(session) : openRailSession(session)) },
      { label: 'Open as a pane on the right', run: () => later.dropSessionInWindow(session, 'right', null) },
      { label: 'Open as a pane below', run: () => later.dropSessionInWindow(session, 'bottom', null) },
    )
    items.push(
      { label: sidebarPinnedKeys.has(key) ? 'Unpin session' : 'Pin session', run: () => toggleSidebarPin(session) },
      {
        label: 'Rename session',
        hint: '⌃R',
        run: () => {
          renameModeRef.current = 'title'
          setRenameSessionKey(key)
          setRenameDraft(formatSessionTitle(session))
          setFocusedPane('sessions')
        },
      },
      // Tags (the web row's tag field): the rail's tag filter lists them. The rename editor takes them comma separated.
      {
        label: parseStoredSessionTags(session.tag).length ? 'Edit tags' : 'Add tags',
        run: () => {
          renameModeRef.current = 'tag'
          setRenameSessionKey(key)
          setRenameDraft(parseStoredSessionTags(session.tag).join(', '))
          setFocusedPane('sessions')
          showNotice('info', 'Tags, comma separated · ⏎ saves · empty clears')
        },
      },
      {
        label: session.inbox?.settledAt ? 'Reopen session' : 'Settle session',
        hint: 'x',
        run: () => runToggleSelectedSessionSettled({ selectedSession: session, setSessions, pendingInboxEditsRef, showNotice, showSettled }),
      },
      // The web rail's z: out of the way for an hour, without settling it.
      {
        label: session.inbox?.snoozedUntil && session.inbox.snoozedUntil > Date.now() ? 'Unsnooze session' : 'Snooze 1 hour',
        run: () => changeSessionInbox(session, session.inbox?.snoozedUntil && session.inbox.snoozedUntil > Date.now() ? 'unsnooze' : 'snooze'),
      },
      ...(session.inbox?.linkedPr
        ? [
            {
              label: `Open pull request #${session.inbox.linkedPr.number}`,
              run: () => {
                void openExternalUrl(session.inbox!.linkedPr!.url).catch((error) => showNotice('error', String(error)))
              },
            },
            ...later.sessionPr.menuItems(session),
            { label: 'Unlink pull request', run: () => changeSessionInbox(session, 'unlink-pr') },
          ]
        : []),
      {
        label: 'Open composer',
        run: () => {
          selectTabSession(session)
          setComposerActive(true)
        },
      },
      { label: 'Change model', run: () => openSessionMenuDialog(session, 'model') },
    )
    const capabilities = getProviderCapabilities(session.provider ?? 'claude')
    if (capabilities.messageFork)
      items.push({
        label: 'Fork session',
        run: () => {
          void forkIntoNewSession(session)
        },
      })
    if (capabilities.resumeAtMessage || capabilities.inPlaceRewind)
      items.push({
        label: 'Rewind conversation',
        run: () => {
          selectTabSession(session)
          void loader.read(session, density, showToolCalls, undefined).then(
            (detail) => {
              if (selectedSessionKeyRef.current !== key) return
              const candidates = rewindCandidates(detail.rawMessages)
              if (!candidates.length) {
                showNotice('info', 'No earlier prompt to rewind to')
                return
              }
              setComposerRewindItems(candidates)
              setComposerRewindIndex(0)
            },
            (error) => showNotice('error', error instanceof Error ? error.message : 'Could not load rewind points'),
          )
        },
      })
    if (sidebarSessionActivity.get(key) === 'running')
      items.push({
        label: 'Interrupt session',
        danger: true,
        run: () => {
          void interruptTuiSessionTurn(session).catch((error) => showNotice('error', error instanceof Error ? error.message : 'Could not interrupt session'))
        },
      })
    const cli = getContinueInCliCommand(session.provider ?? 'claude', session.sessionId, session.cwd)
    if (cli)
      items.push({
        label: 'Copy CLI resume command',
        run: () => {
          void writeClipboard(cli, renderer).then(
            () => showNotice('info', 'Copied CLI resume command'),
            (error) => showNotice('error', String(error)),
          )
        },
      })
    items.push(
      {
        label: 'Copy session ID',
        run: () => {
          void writeClipboard(session.sessionId, renderer).catch((error) => showNotice('error', String(error)))
        },
      },
      {
        label: 'Copy transcript',
        run: () => {
          void sessionMenuTranscript(session, 'copy')
        },
      },
      {
        label: 'Export transcript',
        run: () => {
          void sessionMenuTranscript(session, 'export')
        },
      },
      {
        label: 'Open transcript in pager',
        run: () => {
          void sessionMenuTranscript(session, 'pager')
        },
      },
    )
    for (const command of listPluginCommands('tui')) {
      if (command.requires !== 'session' || !isPluginEnabled(command.pluginId)) continue
      items.push({ label: command.label, hint: command.tuiKeyLabel, run: () => later.runPluginCommand(command, session) })
    }
    // A repository-scoped command that asks to be in the menu (`sessionMenu`) is offered for a session with a folder.
    if (session.cwd) {
      for (const command of listPluginCommands('tui')) {
        if (!command.sessionMenu || command.requires === 'session' || !isPluginEnabled(command.pluginId)) continue
        items.push({ label: command.label, hint: command.tuiKeyLabel, run: () => later.runPluginCommand(command, session) })
      }
    }
    // A tab's own actions lead its menu: the session's list runs past a screen
    // (every plugin's session command joins it), and Close tab sat clipped below.
    const tabItems: ContextMenuItem[] =
      source === 'tab'
        ? [
            { label: 'Close tab', hint: '×', danger: true, run: () => closeSessionTab(session) },
            ...(isPluginEnabled('tab-manager')
              ? [
                  { label: readPinnedTabs().has(key) ? 'Unpin tab' : 'Pin tab', run: () => toggleSessionTabPin(session) },
                  { label: 'Move tab left', run: () => moveSessionTab(session, -1) },
                  { label: 'Move tab right', run: () => moveSessionTab(session, 1) },
                  { label: readPinnedTabsRow() ? 'Pinned tabs: back in the strip' : 'Pinned tabs: own row', run: () => toggleSessionTabsRow() },
                ]
              : []),
          ]
        : []
    setContextMenu({ ...point, title, items: [...tabItems, ...items] })
  })
  const openSurfaceWindowMenu = useStableEvent((surface: WindowSurfaceId, _index: number, point: { x: number; y: number }) => {
    later.openWindowControlMenu(surfaceWindowKey(surface), point)
  })

  const windowLayoutProject = gitRepoCwd || process.cwd()
  // Diff, files and pull requests need a repository; the rest open anywhere.
  const surfaceRestorable = (surface: string) =>
    Object.hasOwn(WINDOW_SURFACE_TITLES, surfaceKindOf(surface)) && (Boolean(gitRepoCwd) || !['diff', 'files', 'pull-request'].includes(surfaceKindOf(surface)))
  useEffect(() => {
    if (!windowPickerOpen) return
    try {
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
    } catch {
      setSavedWindowLayouts(keepEmpty)
    }
  }, [windowLayoutProject, windowPickerOpen])

  const currentWindowLayoutContents = useStableEvent(() => ({
    primaryOpen: false,
    splitTree: reconciledSplitTree ?? undefined,
    arrangement: splitArrangement,
    orientation: splitOrientation,
    readerLast: splitReaderLast,
    readerShare: splitReaderShare,
    secondaryShare: splitSecondaryShare,
    bottomShare: splitBottomShare,
    weights: splitWeights,
    reader: null,
    coordinatorRunId: coordinatorWorkspaceRunId ?? undefined,
    panes: splitPinnedSessions.slice(0, splitPaneCount).map((pane) => sessionKey(pane)),
    surfaces: windowSurfaces,
    order: orderedWindowKeys,
    popoverTabs,
    activePopoverTab,
    floating: floatingWindow,
    stacks: liveWindowStacks,
    surfaceMeta: windowSurfaceMeta,
  }))
  const saveCurrentWindowLayout = useStableEvent((name?: string) => {
    try {
      const saved = saveWindowLayout(windowLayoutProject, currentWindowLayoutContents(), name)
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
      showNotice('info', `Saved ${saved.name} · ${describeSavedLayout(saved)}`)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not save the layout')
    }
  })
  const editSavedWindowLayout = useStableEvent((id: string, name?: string) => {
    try {
      const saved = updateWindowLayout(windowLayoutProject, id, name === undefined ? { layout: currentWindowLayoutContents() } : { name })
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
      showNotice('info', `${name === undefined ? 'Updated' : 'Renamed'} ${saved.name}`)
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Could not edit the layout')
    }
  })

  // Put a saved layout back. Sessions that no longer exist are skipped and said so.
  const restoreWindowLayout = useStableEvent(async (id: string) => {
    const savedWindowLayouts = savedWindowLayoutsCell.get()
    const saved = savedWindowLayouts.find((entry) => entry.id === id)
    if (!saved) return
    const request = ++windowLayoutRestoreRequestRef.current
    const project = windowLayoutProject
    let snapshot: ProtocolRunSnapshot | null = null
    if (saved.coordinatorRunId) {
      try {
        snapshot = await readTuiProtocolRun(saved.coordinatorRunId)
      } catch {
        /* Restore known tabs if the ledger is unavailable. */
      }
    }
    applySavedWindowLayout(id, snapshot, request, project)
  })
  const applySavedWindowLayout = useStableEvent((id: string, snapshot: ProtocolRunSnapshot | null, request: number, project: string) =>
    runApplySavedWindowLayout(
      {
        isolatedView: engineeringLayout.active,
        windowLayoutRestoreRequestRef,
        windowLayoutProject,
        windowPickerOpen,
        setWindowSurfacePeek,
        checkpointWindowLayout,
        setCoordinatorWorkspace,
        savedWindowLayouts: savedWindowLayoutsCell.get(),
        setCoordinatorWorkspaceRunId,
        setWindowPickerOpen,
        sessions,
        openTabSessions,
        setWindowArrangement,
        applySplitOrientation: later.applySplitOrientation,
        setSplitReaderShare,
        setSplitSecondaryShare,
        setSplitBottomShare,
        setSplitWeights,
        setOpenTabSessions,
        setSplitPinnedKeys,
        setSplitPaneCount,
        setWindowSurfaces,
        surfaceRestorable,
        setWindowOrder,
        setPopoverTabs,
        setActivePopoverTab,
        setWindowSplitTree,
        setWindowStacks,
        setWindowSurfaceMeta,
        setFloatingWindow,
        setSplitFocusIndex,
        setSurfacePanelFocused,
        setFocusedPane,
        setWindowZoom,
        selectedSessionKey,
        setWorkspaceHasSession,
        setWorkspaceReaderSession,
        setSelectedSessionKey,
        showNotice,
      },
      id,
      snapshot,
      request,
      project,
    ),
  )

  const deleteSavedWindowLayout = useStableEvent((id: string) => {
    try {
      deleteWindowLayout(windowLayoutProject, id)
      setSavedWindowLayouts(listSavedWindowLayouts(windowLayoutProject))
    } catch {
      /* the list stays as it was */
    }
  })

  return {
    undoWindowLayout,
    redoWindowLayout,
    currentPaneTree,
    rememberClosedWindow,
    reopenClosedWindow,
    applySplitPaneCount,
    addSplitPane,
    closeSplitPane,
    setWindowArrangement,
    moveSessionTab,
    moveSessionTabTo,
    openTabManagerFromStrip,
    toggleSessionTabsRow,
    toggleSessionTabPin,
    openSessionMenuDialog,
    runDeferredSessionCommand,
    openSessionMenu,
    openSurfaceWindowMenu,
    surfaceRestorable,
    saveCurrentWindowLayout,
    editSavedWindowLayout,
    restoreWindowLayout,
    deleteSavedWindowLayout,
  } as const
}
