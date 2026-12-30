/** @jsxImportSource @opentui/react */
// The workspace itself: which one it is, its provider, theme, view and window preferences, and the rows its header takes.
import { useCell, markRootRender } from '../../cell'
import type { PluginSurfaceId } from '../../../../lib/plugins/catalog'
import { useWorkspaceContextGroup } from '../slices/workspaceContext'
import { noteRootRender, FRAME_TIMING_NEEDED, PERF_LOG, recordFramePerf } from '../perf'
import { useRenderer, useTerminalDimensions } from '@opentui/react'
import { usePluginWidgets } from '../../../../lib/plugins/usePluginWidgets'
import { tuiPluginWidgets } from '../../shell/widgetPlugins'
import { useEffect, useRef, useCallback } from 'react'
import { noteRenderFrame } from '../../metricsLogger'
import { useProviderGroup } from '../slices/provider'
import { useWorkspaceState } from '../../workspaceContext'
import type { BoxRenderable } from '@opentui/core'
import { useEngineeringLayout } from '../../engineering/state'
import { useSessionSidebarState } from '../state/sessionSidebarState'
import type { EngineeringKeyHandler } from '../../engineering/EngineeringFrame'
import { usePopoverTabHostKeyGroup } from '../slices/popoverTabHostKey'
import { useDistinctState } from '../../useDistinctState'
import type { SplitPaneHandle } from '../SplitTranscriptPane'
import { useStableEvent } from '../../useStableEvent'
import type { Later } from './later'

export type WorkspaceShell = ReturnType<typeof useWorkspaceShell>

export function useWorkspaceShell({ later }: { later: Later }) {
  const scopedRepositoryOverlayCell = useCell<{
      surface: PluginSurfaceId
      cwd: string
      launch?: import('../../../../lib/plugins/runLaunch').PluginRunLaunchService
    } | null>(null),
    setScopedRepositoryOverlay = scopedRepositoryOverlayCell.set
  const workspaceContextGroup = useWorkspaceContextGroup()
  const { workspacesEnabled } = workspaceContextGroup

  noteRootRender()
  markRootRender(true)
  const renderer = useRenderer()
  const { width: terminalWidth, height: terminalHeight } = useTerminalDimensions()
  const topBarWidgets = usePluginWidgets('tui', tuiPluginWidgets, 'top-bar')

  // Frame-timing canary (no-op unless BRUMBY_PERF=1). Stamp at the top of
  // every render; the effect below reads it after commit.
  const renderStartedAt = FRAME_TIMING_NEEDED ? performance.now() : 0
  useEffect(() => {
    if (!FRAME_TIMING_NEEDED) return
    const durationMs = performance.now() - renderStartedAt
    if (PERF_LOG) recordFramePerf(durationMs)
    noteRenderFrame(durationMs)
  })
  useEffect(() => {
    const clearTranscriptDiffHover = () => setHoveredTranscriptDiffAnchor(null)
    renderer.on('blur', clearTranscriptDiffHover)
    return () => {
      renderer.off('blur', clearTranscriptDiffHover)
    }
  }, [renderer])
  const providerGroup = useProviderGroup()
  const { setHoveredTranscriptDiffAnchor, viewSpec, setWindowPresentation, fullscreenMode, presentationResolverRef, setWindowPickerOpen } = providerGroup
  // Measured sizes are kept by the workspace, so a switch back lays out once at the size it had.
  const [topBarHeight, setTopBarHeight] = useWorkspaceState('topBarHeight', 1, false)
  const topBarLimit = Math.max(1, terminalHeight - 9)
  const topBarRows = !viewSpec.hideToolbar && !fullscreenMode && topBarWidgets.length > 0 && terminalHeight > 1 ? Math.min(topBarHeight, topBarLimit) : 0
  const workspaceSwitcherVisible = workspacesEnabled && viewSpec.workspaceSwitcher && !fullscreenMode
  const [topCenterRows, setTopCenterRows] = useWorkspaceState('topCenterRows', 0, false)
  // Local widget cards can reserve rows. The compact top-center widgets float above them.
  const reserveTopCenter = terminalHeight > 10 && (topBarRows > 0 || workspaceSwitcherVisible)
  const headerRows = topBarRows + (reserveTopCenter ? Math.min(topCenterRows, terminalHeight - topBarRows - 8) : 0)
  const shellHeight = terminalHeight - headerRows
  // The workspace body sits under the header rows (the Omni bar), and an absolute
  // child is placed relative to its parent. Renderable geometry and pointer events
  // are in screen cells, so overlays drawn in the body convert with bodyOrigin, or
  // every one of them lands a row low whenever the Omni bar is on.
  const workspaceBodyRef = useRef<BoxRenderable | null>(null)
  const bodyOrigin = { x: workspaceBodyRef.current?.x ?? 0, y: workspaceBodyRef.current?.y ?? headerRows }
  const engineeringLayout = useEngineeringLayout(terminalWidth, shellHeight)
  const { activity: sidebarActivity, setActivity: setSidebarActivity, pinnedKeys: legacySidebarPinnedKeys, dropLegacyPin } = useSessionSidebarState()
  const { width, height } = engineeringLayout
  const [composerHeightPreference, setComposerHeightPreference] = useWorkspaceState<number | undefined>('composerHeightPreference', undefined)
  const manualComposerHeight = engineeringLayout.active ? engineeringLayout.preferences.composerRows : composerHeightPreference
  const setManualComposerHeight = (rows: number | undefined) => {
    if (engineeringLayout.active) engineeringLayout.setPreferences((previous) => ({ ...previous, composerRows: rows }))
    else setComposerHeightPreference(rows)
  }
  const engineeringKeyRef = useRef<EngineeringKeyHandler | null>(null)

  const popoverTabHostKeyGroup = usePopoverTabHostKeyGroup({
    presentationResolverRef,
    setWindowPresentation,
    setWindowPickerOpen,
  })
  // Retain the explicit creation target while its session is being prepared.
  const [composerPreferredTargetKey, setComposerPreferredTargetKey] = useWorkspaceState<string | null>('composerPreferredTargetKey', null)
  const [composerPreparingTargetKey, setComposerPreparingTargetKey] = useDistinctState<string | null>(null)
  const composerPreparingTargetKeyRef = useRef<string | null>(null)
  // Stable predicate the panes poll through, so none of them re-subscribes
  // when the reader's load state flips.
  const splitPaneShouldYield = useCallback(() => later.foregroundLoadInFlightRef.current || later.pendingForegroundLoadRef.current !== null, [])
  const splitPaneHandlesRef = useRef(new Map<number, SplitPaneHandle>())
  const registerSplitPaneHandle = useStableEvent((paneIndex: number, handle: SplitPaneHandle | null, expected?: SplitPaneHandle) => {
    if (handle) splitPaneHandlesRef.current.set(paneIndex, handle)
    else if (!expected || splitPaneHandlesRef.current.get(paneIndex) === expected) splitPaneHandlesRef.current.delete(paneIndex)
  })

  return {
    ...workspaceContextGroup,
    ...providerGroup,
    ...popoverTabHostKeyGroup,
    scopedRepositoryOverlayCell,
    setScopedRepositoryOverlay,
    renderer,
    terminalWidth,
    terminalHeight,
    topBarWidgets,
    setTopBarHeight,
    topBarLimit,
    topBarRows,
    workspaceSwitcherVisible,
    setTopCenterRows,
    reserveTopCenter,
    headerRows,
    shellHeight,
    workspaceBodyRef,
    bodyOrigin,
    engineeringLayout,
    sidebarActivity,
    setSidebarActivity,
    legacySidebarPinnedKeys,
    dropLegacyPin,
    width,
    height,
    manualComposerHeight,
    setManualComposerHeight,
    engineeringKeyRef,
    composerPreferredTargetKey,
    setComposerPreferredTargetKey,
    composerPreparingTargetKey,
    setComposerPreparingTargetKey,
    composerPreparingTargetKeyRef,
    splitPaneShouldYield,
    splitPaneHandlesRef,
    registerSplitPaneHandle,
  } as const
}
