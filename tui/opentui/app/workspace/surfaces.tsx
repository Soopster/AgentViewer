/** @jsxImportSource @opentui/react */
// Plugin surfaces as windows and as tabs.
import { useRef, useEffect } from 'react'
import { useStableEvent } from '../../useStableEvent'
import { type WindowSurfaceKind, surfaceKindOf, WINDOW_SURFACE_TITLES, surfaceTitle } from '../../windowSurfaceNames'
import type { WindowSurfaceId } from '../SplitTranscriptPane'
import { isSurfaceWindowKey, surfaceIdOfKey, surfaceWindowKey } from '../../windowOrder'
import { runOpenSurfaceWindow, runOpenPopoverWindow } from '../actions/windows'
import { closeInteractiveCoordinator } from '../../interactiveCoordinatorStore'
import { keepFiltered } from '../collections'
import { focusAfterWindowClose } from '../../windowControls'
import { sessionKey } from '../sessionList'
import { fitText } from '../../textLayout'
import { formatSessionTitle } from '../../../format'
import type { Session } from '../../../../lib/types'
import { type SurfaceMeta, type PopoverWindowKind, isPopoverWindowKind, pinFor, findPopoverWindow, nextSurfaceId, POPOVER_WINDOWS } from '../../popoverWindows'
import { isPluginSurfaceId, getPluginSurface } from '../../../../lib/plugins/catalog'
import { MULTI_INSTANCE_SURFACES, SURFACE_POPOVER_KINDS } from '../layoutConstants'
import { copySurfaceViewState, surfaceViewNamespace } from '../../windowViewState'
import { activeSurface, closeSurface as closeSurfaceIn } from '../../surfacePanelState'
import type { RightPanelSurfaceKind } from '../../../../lib/rightPanel'
import type { WorkspaceProps } from './types'
import type { WorkspaceShell } from './shell'
import type { SessionSelection } from './selection'
import type { InteractionState } from './interaction'
import type { WorkspaceLifecycle } from './lifecycle'
import type { RailModel } from './rail'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { ViewSettings } from './views'
import type { SessionActions } from './sessionActions'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { Later } from './later'

export type SurfaceWindows = ReturnType<typeof useSurfaceWindows>

export function useSurfaceWindows({
  props,
  shell,
  selection,
  interaction,
  lifecycle,
  rail,
  geometry,
  reader,
  views,
  sessionActions,
  position,
  presentation,
  layouts,
  later,
}: {
  props: WorkspaceProps
  shell: WorkspaceShell
  selection: SessionSelection
  interaction: InteractionState
  lifecycle: WorkspaceLifecycle
  rail: RailModel
  geometry: WindowGeometry
  reader: ReaderGeometry
  views: ViewSettings
  sessionActions: SessionActions
  position: ReaderPosition
  presentation: Presentation
  layouts: WindowLayouts
  later: Later
}) {
  const { selectedSessionKey } = props
  const {
    workspaceContext,
    workspaceId,
    windowPresentation,
    setWindowPresentation,
    splitPaneCount,
    splitArrangement,
    splitReaderLast,
    windowSplitTree,
    windowSurfacePeek,
    setWindowSurfacePeek,
    windowSurfaces,
    setWindowSurfaces,
    windowSurfaceMeta,
    setWindowSurfaceMeta,
    popoverTabs,
    setPopoverTabs,
    activePopoverTab,
    setActivePopoverTab,
    engineeringLayout,
    setPopoverTabHostKey,
    pendingSurfaceFocusRef,
    parkedWindowKeysRef,
    windowSurfaceKeysRef,
    windowSurfaceCaptureRef,
    windowShellSelectionRef,
    setContextMenu,
    splitFocusIndex,
    setSplitFocusIndex,
  } = shell
  const { surfacePanelOpen, setSurfacePanelOpen, setSurfacePanelFocused, surfacePanel, setSurfacePanel, sessions } = selection
  const {
    setFocusedPane,
    pluginOverlay,
    setPluginOverlay,
    attentionOpen,
    setAttentionOpen,
    fileHistoryPath,
    setFileHistoryPath,
    setOpenTabSessions,
    syncingTabSelectionRef,
    teammatesOpen,
    teammatesModalOpen,
  } = interaction
  const { selectedSessionIdentity } = lifecycle
  const { gitRepoCwd } = rail
  const { openTabByKey, windowItems, floatingKey, windowStackFor, focusedWindowSurface } = geometry
  const { visibleTabSessions } = reader
  const { chooseTranscriptView } = views
  const { selectTabSession, switchToTab, openTeammatesPanel } = sessionActions
  const { showNotice } = position
  const { checkpointWindowLayout } = presentation
  const { rememberClosedWindow, setWindowArrangement } = layouts

  // A surface into the layout: out of the side panel, into a window, focused.
  // `another` opens a further window of a kind that can have several; otherwise
  // a kind already in a window is focused there rather than opened twice.
  const pendingEngineeringInspector = useRef(false)
  const openSurfaceWindow = useStableEvent(
    (kind: WindowSurfaceKind, options: { another?: boolean; fromPanelId?: string; fromTab?: WindowSurfaceId; cwd?: string } = {}) => {
      if (kind === 'engineering-inspector') {
        if (!engineeringLayout.active) {
          pendingEngineeringInspector.current = true
          chooseTranscriptView('engineering')
          return
        }
        engineeringLayout.setPreferences((previous) => ({ ...previous, inspectorPlacement: 'window', inspectorOpen: true, inspectorExpanded: false }))
        const parked = [...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)
        const existing = [...popoverTabs, ...parked].find((id) => surfaceKindOf(id) === kind)
        if (existing) {
          if (popoverTabs.includes(existing)) showPopoverTab(existing)
          else later.activateWindowTab(surfaceWindowKey(existing))
          return
        }
      }
      return runOpenSurfaceWindow(
        {
          isolatedView: engineeringLayout.active,
          showNotice,
          surfacePanel,
          windowSurfaces,
          pendingSurfaceFocusRef,
          setFocusedPane,
          setWindowSurfaces,
          popoverTabs,
          parkedWindowKeysRef,
          checkpointWindowLayout,
          pluginOverlay,
          workspaceContext,
          windowShellSelectionRef,
          setSurfacePanel,
          setSurfacePanelOpen,
          setSurfacePanelFocused,
          setWindowSurfaceMeta,
          gitRepoCwd,
          windowSplitTree,
          splitArrangement,
          splitPaneCount,
          setWindowArrangement,
          splitReaderLast,
        },
        kind,
        options,
      )
    },
  )
  useEffect(() => {
    if (engineeringLayout.active && pendingEngineeringInspector.current) {
      pendingEngineeringInspector.current = false
      openSurfaceWindow('engineering-inspector')
    }
  }, [engineeringLayout.active, openSurfaceWindow])
  const returningPopoverRef = useRef(false)
  const closeSurfaceWindow = useStableEvent((surface: WindowSurfaceId, moving = false) => {
    if (surfaceKindOf(surface) === 'engineering-inspector' && !moving)
      engineeringLayout.setPreferences((previous) => ({ ...previous, inspectorPlacement: 'dock', inspectorOpen: false, inspectorExpanded: false }))
    if (!moving && !returningPopoverRef.current) {
      if (surfaceKindOf(surface) === 'teammates' && teammatesOpen) closeInteractiveCoordinator()
    }
    if (floatingKey === surfaceWindowKey(surface)) {
      later.closeFloatingWindow(!moving)
      return
    }
    if (windowStackFor(surfaceWindowKey(surface))) {
      later.closeWindowTab(surfaceWindowKey(surface), !moving)
      return
    }
    if (windowSurfacePeek === surface) setWindowSurfacePeek(null)
    if (!moving) rememberClosedWindow(surfaceWindowKey(surface))
    checkpointWindowLayout()
    setWindowSurfaces((current) => keepFiltered(current, (entry) => entry !== surface))
    setWindowSurfaceMeta((current) => {
      if (!(surface in current)) return current
      const next = { ...current }
      delete next[surface]
      return next
    })
    windowSurfaceKeysRef.current.delete(surface)
    windowSurfaceCaptureRef.current.delete(surface)
    setSplitFocusIndex(
      focusAfterWindowClose(
        splitFocusIndex,
        windowItems.findIndex((item) => item.kind === 'surface' && item.surface === surface),
        windowItems.length,
      ),
    )
  })
  // A window's title, naming what it is pinned to.
  const windowSurfaceTitle = (surface: WindowSurfaceId): string => {
    const meta = windowSurfaceMeta[surface]
    const base = WINDOW_SURFACE_TITLES[surfaceKindOf(surface)] ?? surface
    if (meta?.session) {
      const session = openTabByKey.get(meta.session) ?? sessions.find((entry) => sessionKey(entry) === meta.session)
      return `${base} · ${session ? fitText(formatSessionTitle(session), 32).trimEnd() : 'session gone'}`
    }
    if (meta?.path) return `${base} · ${meta.path}`
    return surfaceTitle(surface)
  }
  const pinnedSessionOf = (surface: WindowSurfaceId): Session | null => {
    const key = windowSurfaceMeta[surface]?.session
    if (!key) return null
    return openTabByKey.get(key) ?? sessions.find((entry) => sessionKey(entry) === key) ?? null
  }
  // The popover of a kind, open or closed: what a window of it replaces.
  // `pin` reopens a path-pinned popover (file history) on its path.
  const setPopoverOpen = (kind: WindowSurfaceKind, open: boolean, pin?: SurfaceMeta) => {
    // File history has an overlay slot of its own, above the plugin overlay.
    if (kind === 'engineering-inspector' && open) {
      chooseTranscriptView('engineering')
      engineeringLayout.setPreferences((previous) => ({ ...previous, inspectorPlacement: 'dock', inspectorOpen: true, inspectorExpanded: true }))
    } else if (kind === 'file-history') setFileHistoryPath(open ? (pin?.path ?? null) : null)
    // Teammates stay open while windowed (below); every other plugin surface is the overlay.
    else if (isPluginSurfaceId(kind) && kind !== 'teammates') setPluginOverlay((current) => (open ? kind : current === kind ? null : current))
    else if (kind === 'attention') setAttentionOpen(open)
    // Teammates and diagnostics stay open while windowed (their modal is
    // suppressed), so moving between the two forms changes nothing here.
  }
  // The popover open now, if it can become a window. Order is the popovers' own
  // key-routing order, so ⌃⇧W takes the one that is taking the keys.
  const openPopoverKind = (): PopoverWindowKind | null =>
    fileHistoryPath && gitRepoCwd
      ? 'file-history'
      : pluginOverlay && isPopoverWindowKind(pluginOverlay)
        ? pluginOverlay
        : attentionOpen
          ? 'attention'
          : teammatesModalOpen
            ? 'teammates'
            : null
  const readerPin = () => ({ session: selectedSessionIdentity, path: fileHistoryPath })
  // A popover into a window, pinned to the reader's session (or nothing),
  // focused. A window already showing it for that pin is focused instead.
  // `placement`: beside the reader (a window in the layout), filling this tab's
  // window area (that window zoomed; ⌃B m restores the layout), or a new
  // workspace tab of its own.
  const openPopoverWindow = useStableEvent(
    (kind: PopoverWindowKind, pin: SurfaceMeta = pinFor(kind, readerPin()), placement: 'beside' | 'fill' | 'tab' = 'beside') => {
      if (kind === 'engineering-inspector') {
        openSurfaceWindow(kind)
        return
      }
      return runOpenPopoverWindow(
        {
          isolatedView: engineeringLayout.active,
          readerPin,
          teammatesOpen,
          openTeammatesPanel,
          setPopoverOpen,
          openPopoverInNewTab,
          openPopoverTab,
          parkedWindowKeysRef,
          windowSurfaces,
          windowSurfaceMeta,
          activateWindowTab: later.activateWindowTab,
          pendingSurfaceFocusRef,
          setFocusedPane,
          setWindowSurfaces,
          checkpointWindowLayout,
          workspaceContext,
          setWindowSurfaceMeta,
          windowSplitTree,
          splitArrangement,
          splitPaneCount,
          setWindowArrangement,
          splitReaderLast,
          showNotice,
        },
        kind,
        pin,
        placement,
      )
    },
  )
  // A popover in a new workspace tab: the tab's layout is that one window,
  // filling the area — split, tab or float it there like any other.
  const openPopoverInNewTab = useStableEvent((kind: WindowSurfaceKind, pin: SurfaceMeta) => {
    const controller = workspaceContext.controller
    const pinned = pin.session ? (openTabByKey.get(pin.session) ?? sessions.find((entry) => sessionKey(entry) === pin.session) ?? null) : null
    const workspace = controller.addWorkspace(workspaceContext.space.id)
    if (!workspace) {
      showNotice('error', 'Could not open a new tab')
      return
    }
    const runtime = controller.runtime(workspace)
    // Persisted like any workspace state (workspaceWindowMove writes the same way).
    const write = (key: string, value: unknown) => {
      runtime.persistent.add(key)
      runtime.set(key, value)
    }
    write('workspaceLaunched', true)
    write('windowSurfaces', [kind])
    write('windowSurfaceMeta', { [kind]: pin })
    runtime.set('windowPresentation', { mode: 'zoom', target: surfaceWindowKey(kind) })
    write('splitFocusIndex', 0)
    if (pinned) {
      write('openTabSessions', [pinned])
      write('selectedSessionKey', sessionKey(pinned))
    }
    controller.rename(workspace.id, WINDOW_SURFACE_TITLES[kind].slice(2))
  })
  // A popover as a tab of this workspace's tab strip, shown in the reader's place.
  const showPopoverTab = useStableEvent((id: WindowSurfaceId) => {
    if (windowPresentation) setWindowPresentation({ ...windowPresentation, target: surfaceWindowKey(id) })
    const focused = splitFocusIndex !== null && splitFocusIndex >= 0 ? windowItems[splitFocusIndex] : null
    setPopoverTabHostKey(focused?.kind === 'session' ? sessionKey(focused.session) : (selectedSessionKey ?? null))
    setActivePopoverTab(id)
    setSplitFocusIndex(null)
    setWindowSurfacePeek(null)
    setFocusedPane('messages')
  })
  // `from` is a window being turned into the tab: its view state (a shell's
  // scrollback selection, a browser's page) goes with it, and a kind that may
  // have several instances gets a fresh tab rather than reusing the first.
  const openPopoverTab = useStableEvent((kind: WindowSurfaceKind, pin: SurfaceMeta, from?: WindowSurfaceId) => {
    setPopoverOpen(kind, false)
    const existing = isPopoverWindowKind(kind)
      ? findPopoverWindow(popoverTabs, windowSurfaceMeta, kind, pin)
      : MULTI_INSTANCE_SURFACES.has(kind) && from
        ? null
        : (popoverTabs.find((id) => surfaceKindOf(id) === kind) ?? null)
    if (existing) {
      showPopoverTab(existing)
      return
    }
    const parked = [...parkedWindowKeysRef.current].filter(isSurfaceWindowKey).map(surfaceIdOfKey)
    const id = nextSurfaceId(kind, new Set([...windowSurfaces, ...parked, ...popoverTabs]))
    if (isPluginSurfaceId(kind) && (!isPopoverWindowKind(kind) || !POPOVER_WINDOWS[kind].single))
      copySurfaceViewState(workspaceContext.runtime, 'root', surfaceViewNamespace(kind, id), getPluginSurface(kind).pluginId)
    if (from && from !== id) {
      copySurfaceViewState(workspaceContext.runtime, surfaceViewNamespace(kind, from), surfaceViewNamespace(kind, id))
      const selected = workspaceContext.runtime.values.get(`${surfaceViewNamespace(kind, id)}:process:selectedId`) ?? windowShellSelectionRef.current.get(from)
      if (typeof selected === 'string') windowShellSelectionRef.current.set(id, selected)
    }
    setWindowSurfaceMeta((current) => ({ ...current, [id]: pin }))
    setPopoverTabs((current) => [...current, id])
    showPopoverTab(id)
  })
  // The focused window, else the side panel's active surface, becomes a tab of the strip.
  const surfaceToTab = useStableEvent(() => {
    if (focusedWindowSurface && !popoverTabs.includes(focusedWindowSurface)) {
      const from = focusedWindowSurface
      const pin = windowSurfaceMeta[from] ?? {}
      closeSurfaceWindow(from, true)
      openPopoverTab(surfaceKindOf(from), pin, from)
      return
    }
    const entry = surfacePanelOpen ? activeSurface(surfacePanel) : null
    if (!entry) {
      showNotice('info', 'Focus a window or open the side panel first')
      return
    }
    setSurfacePanel((current) => closeSurfaceIn(current, entry.id))
    if (surfacePanel.surfaces.length <= 1) setSurfacePanelOpen(false)
    openPopoverTab(entry.kind, { cwd: entry.cwd ?? gitRepoCwd }, `panel:${entry.id}`)
  })
  // `keep` leaves a store-backed popover open (it is moving, not closing).
  const closePopoverTab = useStableEvent((id: WindowSurfaceId, keep = false) => {
    if (!keep) {
      checkpointWindowLayout()
      rememberClosedWindow(surfaceWindowKey(id))
    }
    const kind = surfaceKindOf(id)
    if (!keep) {
      if (kind === 'teammates' && teammatesOpen) closeInteractiveCoordinator()
    }
    setPopoverTabs((current) => keepFiltered(current, (entry) => entry !== id))
    if (!keep)
      setWindowSurfaceMeta((current) => {
        if (!(id in current)) return current
        const next = { ...current }
        delete next[id]
        return next
      })
    windowSurfaceKeysRef.current.delete(id)
    windowSurfaceCaptureRef.current.delete(id)
    if (activePopoverTab === id) setActivePopoverTab(null)
  })
  // A popover tab back to full screen, or out into a window.
  const popoverTabToFullScreen = useStableEvent((id: WindowSurfaceId) => {
    const kind = surfaceKindOf(id)
    if (!isPopoverWindowKind(kind) && !SURFACE_POPOVER_KINDS.has(kind)) return
    const meta = windowSurfaceMeta[id]
    const pinned = pinnedSessionOf(id)
    closePopoverTab(id, true)
    if (pinned && sessionKey(pinned) !== selectedSessionKey) {
      if (!openTabByKey.has(sessionKey(pinned))) setOpenTabSessions((current) => [...current, pinned])
      selectTabSession(pinned)
    }
    setPopoverOpen(kind, true, meta)
  })
  const popoverTabToWindow = useStableEvent((id: WindowSurfaceId) => {
    const kind = surfaceKindOf(id)
    const meta = windowSurfaceMeta[id] ?? {}
    closePopoverTab(id, true)
    if (isPopoverWindowKind(kind)) openPopoverWindow(kind, meta)
    else openSurfaceWindow(kind as RightPanelSurfaceKind, { fromTab: id, cwd: meta.cwd })
  })
  const openPopoverTabMenu = useStableEvent((id: WindowSurfaceId, point: { x: number; y: number }) => {
    setContextMenu({
      ...point,
      title: windowSurfaceTitle(id),
      items: [
        { label: 'Open as a window', run: () => popoverTabToWindow(id) },
        { label: 'Open full screen', hint: '⌃⇧W', run: () => popoverTabToFullScreen(id) },
        { label: 'Close tab', hint: '×', danger: true, run: () => closePopoverTab(id) },
      ],
    })
  })
  // A popover tab into another workspace, as a window of its layout.
  const openPopoverTabMoveMenu = useStableEvent((id: WindowSurfaceId) => {
    later.openMoveWorkspaceMenu(workspaceId, surfaceWindowKey(id), true)
  })

  // The strip's entry at `index`: a session tab or a popover tab.
  const selectStripIndex = useStableEvent((index: number) => {
    if (syncingTabSelectionRef.current) return
    if (index < visibleTabSessions.length) {
      const tab = visibleTabSessions[index]
      if (tab) switchToTab(tab)
      return
    }
    const id = popoverTabs[index - visibleTabSessions.length]
    if (id) showPopoverTab(id)
  })

  return {
    openSurfaceWindow,
    returningPopoverRef,
    closeSurfaceWindow,
    windowSurfaceTitle,
    pinnedSessionOf,
    setPopoverOpen,
    openPopoverKind,
    readerPin,
    openPopoverWindow,
    openPopoverInNewTab,
    showPopoverTab,
    openPopoverTab,
    surfaceToTab,
    closePopoverTab,
    popoverTabToFullScreen,
    popoverTabToWindow,
    openPopoverTabMenu,
    openPopoverTabMoveMenu,
    selectStripIndex,
  } as const
}
