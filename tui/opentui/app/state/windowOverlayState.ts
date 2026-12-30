/** @jsxImportSource @opentui/react */
import { useCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import React, { useRef } from 'react'
import { type SurfaceMeta } from '../../popoverWindows'
import { useEngineeringWorkspaceState } from '../../engineering/state'
import { type SavedWindowLayout } from '../../windowLayoutStore'
import { type WindowSurfaceId } from '../SplitTranscriptPane'

export function useWindowOverlayState() {
  const [windowPickerOpen, setWindowPickerOpen] = useDistinctState(false)
  const windowSwitcherOpenCell = useCell(false),
    setWindowSwitcherOpen = windowSwitcherOpenCell.set
  const [overviewPendingTarget, setOverviewPendingTarget] = useEngineeringWorkspaceState<string | null>('windowOverviewPendingTarget', null, false)
  const windowBroadcastOpenCell = useCell(false),
    setWindowBroadcastOpen = windowBroadcastOpenCell.set
  const [windowSurfacePeek, setWindowSurfacePeek] = useDistinctState<WindowSurfaceId | null>(null)
  const windowSwitcherKeyRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean) | null>(null)
  const windowBroadcastKeyRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean) | null>(null)
  const windowLayoutRestoreRequestRef = useRef(0)
  const windowLayoutPreviewCell = useCell<string | null>(null),
    setWindowLayoutPreview = windowLayoutPreviewCell.set
  const windowObservedFocusRef = useRef<string | null>(null)
  // This project's saved layouts, read when the menu opens.
  const savedWindowLayoutsCell = useCell<SavedWindowLayout[]>([]),
    setSavedWindowLayouts = savedWindowLayoutsCell.set
  // Surfaces (a shell, the diff, files) open as windows in the layout, after
  // the session panes. A kind lives in one place: here or in the side panel,
  // because both would hand the same key-handler refs to two mounted views.
  const [windowSurfaces, setWindowSurfaces] = useEngineeringWorkspaceState<WindowSurfaceId[]>('windowSurfaces', [])
  // What each popover window is pinned to (popoverWindows.ts), by window id.
  const [windowSurfaceMeta, setWindowSurfaceMeta] = useEngineeringWorkspaceState<Record<WindowSurfaceId, SurfaceMeta>>('windowSurfaceMeta', {})
  // Popovers opened as tabs of this workspace's tab strip ("Fill this tab"), by
  // surface id, and the one shown in the reader's place (null: the reader).
  const [popoverTabs, setPopoverTabs] = useEngineeringWorkspaceState<WindowSurfaceId[]>('popoverTabs', [])
  const popoverTabFrameRef = useRef<(() => React.ReactNode) | null>(null)
  const [activePopoverTab, setActivePopoverTab] = useEngineeringWorkspaceState<WindowSurfaceId | null>('activePopoverTab', null)

  return {
    windowPickerOpen,
    setWindowPickerOpen,
    windowSwitcherOpenCell,
    setWindowSwitcherOpen,
    overviewPendingTarget,
    setOverviewPendingTarget,
    windowBroadcastOpenCell,
    setWindowBroadcastOpen,
    windowSurfacePeek,
    setWindowSurfacePeek,
    windowSwitcherKeyRef,
    windowBroadcastKeyRef,
    windowLayoutRestoreRequestRef,
    windowLayoutPreviewCell,
    setWindowLayoutPreview,
    windowObservedFocusRef,
    savedWindowLayoutsCell,
    setSavedWindowLayouts,
    windowSurfaces,
    setWindowSurfaces,
    windowSurfaceMeta,
    setWindowSurfaceMeta,
    popoverTabs,
    setPopoverTabs,
    popoverTabFrameRef,
    activePopoverTab,
    setActivePopoverTab,
  }
}
