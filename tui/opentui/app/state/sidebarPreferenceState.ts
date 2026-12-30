/** @jsxImportSource @opentui/react */
import { useCell, useDerivedCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import { useRef } from 'react'
import { type TuiPluginCapture } from '../../shell/pluginTypes'
import { useWorkspaceState, useAppState, useWorkspaceCell } from '../../workspaceContext'
import { useEngineeringWorkspaceState, useEngineeringAppState } from '../../engineering/state'
import { EMPTY_SURFACE_PANEL } from '../../surfacePanelState'
import { readTuiRuntimeActivity, type TuiSidebarSort } from '../../../../lib/tui/service'
import { type RunningSessionRef, type Session } from '../../../../lib/types'
import type { LiveSubagentSession } from '../../../../lib/subagentActivity'
import { type PendingInboxEdit } from '../types'
import { DEFAULT_SIDEBAR_WIDTH, TASK_PANEL_DEFAULT_WIDTH, SURFACE_PANEL_DEFAULT_WIDTH, SURFACE_PANEL_DEFAULT_ROWS } from '../layoutConstants'

export function useSidebarPreferenceState() {
  const [showToolCalls, setShowToolCalls] = useEngineeringAppState('showToolCalls', true)
  const [velocityScrollEnabled, setVelocityScrollEnabled] = useAppState('velocityScrollEnabled', false)
  const [sidebarSort, setSidebarSort] = useDistinctState<TuiSidebarSort>('project')
  const [hideScratch, setHideScratch] = useDistinctState(false)
  const [showSettled, setShowSettled] = useDistinctState(false)
  const pendingInboxEditsRef = useRef<Map<string, PendingInboxEdit>>(new Map())
  const [sidebarView, setSidebarView] = useDistinctState<'sessions' | 'coordinator'>('sessions')
  const [sidebarWidthPreference, setSidebarWidthPreference] = useAppState('sidebarWidthPreference', DEFAULT_SIDEBAR_WIDTH)
  const [taskPanelWidth, setTaskPanelWidth] = useEngineeringWorkspaceState('taskPanelWidth', TASK_PANEL_DEFAULT_WIDTH)
  const [taskPanelExpanded, setTaskPanelExpanded] = useEngineeringWorkspaceState('taskPanelExpanded', false)
  // Surface panel: the terminal half of the web's right-hand panel. Open
  // surfaces live here; the panel is only *shown* when it is open, so the
  // reader keeps the full width until the user asks for it (⇧O).
  const [surfacePanelOpen, setSurfacePanelOpen] = useEngineeringWorkspaceState('surfacePanelOpen', false)
  const [surfacePanelFocused, setSurfacePanelFocused] = useDistinctState(false)
  const [surfacePanelWidth, setSurfacePanelWidth] = useEngineeringWorkspaceState('surfacePanelWidth', SURFACE_PANEL_DEFAULT_WIDTH)
  // Beside the reader (a column) or under it (a row), switched with `|` and kept in tui.json.
  const [surfacePanelPlacement, setSurfacePanelPlacement] = useEngineeringWorkspaceState<'right' | 'bottom'>('surfacePanelPlacement', 'right')
  const [surfacePanelRows, setSurfacePanelRows] = useEngineeringWorkspaceState('surfacePanelRows', SURFACE_PANEL_DEFAULT_ROWS)
  // A border drag in progress, and the last column/row the pointer was at.
  const surfacePanelResizingCell = useCell(false),
    setSurfacePanelResizing = surfacePanelResizingCell.set
  const surfacePanelResizeFromRef = useRef<number | null>(null)
  // Expanded: the panel takes everything the sidebar and the reader's minimum
  // leave. The reader stays mounted rather than being torn down — it keeps the
  // transcript's scroll position and its live-turn subscriptions alive, so
  // collapsing the panel again is instant instead of a full re-read.
  const [surfacePanelExpanded, setSurfacePanelExpanded] = useEngineeringWorkspaceState('surfacePanelExpanded', false)
  const [surfacePanel, setSurfacePanel] = useEngineeringWorkspaceState('surfacePanel', EMPTY_SURFACE_PANEL)
  const surfaceBrowserRecentCell = useWorkspaceCell<string[]>('surfaceBrowserRecent', []),
    setSurfaceBrowserRecent = surfaceBrowserRecentCell.set
  const surfacePanelKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)
  // The side panel's plugin surface: its key handler and its claim on input
  // (TuiPluginCapture). The Terminal claims `input` while a command is typed
  // (keys reach its <input>) and `terminal` while a shell has the keyboard
  // (every key goes to the shell, the panel's own chords included, until ⌃]).
  const surfacePluginKeyRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean | void) | null>(null)
  const surfacePluginKeyCaptureRef = useRef<TuiPluginCapture>(false)
  const [sessions, setSessions] = useWorkspaceState<Session[]>('sessions', [], false)
  const sessionsRef = useRef<Session[]>([])
  const runningSessionsCell = useCell<RunningSessionRef[]>([]),
    setRunningSessions = runningSessionsCell.set
  // The live-turn registry's last answer is kept by the workspace (not persisted), so a remount
  // shows it at once and the next poll changes nothing unless the registry did.
  const waitingSessionsCell = useWorkspaceCell<Awaited<ReturnType<typeof readTuiRuntimeActivity>>['waiting']>('runtimeWaiting', [], false),
    setWaitingSessions = waitingSessionsCell.set
  const brumbyAttentionNotesCell = useWorkspaceCell<Awaited<ReturnType<typeof readTuiRuntimeActivity>>['attention']>('runtimeAttention', [], false),
    setBrumbyAttentionNotes = brumbyAttentionNotesCell.set

  // The sub-agents each session has at work: reported live, from the same poll, or read off the transcripts of the
  // chat on screen when another program runs it. Drawn by the roster and the windows; the root reads only counts.
  const runtimeSubagentsCell = useWorkspaceCell<LiveSubagentSession[]>('runtimeSubagents', [], false),
    setLiveSubagents = runtimeSubagentsCell.set
  const externalSubagentsCell = useCell<LiveSubagentSession[]>([]),
    setExternalSubagents = externalSubagentsCell.set
  const liveSubagentsCell = useDerivedCell(
    [runtimeSubagentsCell, externalSubagentsCell],
    () => [...runtimeSubagentsCell.get(), ...externalSubagentsCell.get()],
    [],
  )

  return {
    liveSubagentsCell,
    setLiveSubagents,
    setExternalSubagents,
    showToolCalls,
    setShowToolCalls,
    velocityScrollEnabled,
    setVelocityScrollEnabled,
    sidebarSort,
    setSidebarSort,
    hideScratch,
    setHideScratch,
    showSettled,
    setShowSettled,
    pendingInboxEditsRef,
    sidebarView,
    setSidebarView,
    sidebarWidthPreference,
    setSidebarWidthPreference,
    taskPanelWidth,
    setTaskPanelWidth,
    taskPanelExpanded,
    setTaskPanelExpanded,
    surfacePanelOpen,
    setSurfacePanelOpen,
    surfacePanelFocused,
    setSurfacePanelFocused,
    surfacePanelWidth,
    setSurfacePanelWidth,
    surfacePanelPlacement,
    setSurfacePanelPlacement,
    surfacePanelRows,
    setSurfacePanelRows,
    surfacePanelResizingCell,
    setSurfacePanelResizing,
    surfacePanelResizeFromRef,
    surfacePanelExpanded,
    setSurfacePanelExpanded,
    surfacePanel,
    setSurfacePanel,
    surfaceBrowserRecentCell,
    setSurfaceBrowserRecent,
    surfacePanelKeyHandlerRef,
    surfacePluginKeyRef,
    surfacePluginKeyCaptureRef,
    sessions,
    setSessions,
    sessionsRef,
    runningSessionsCell,
    setRunningSessions,
    waitingSessionsCell,
    setWaitingSessions,
    brumbyAttentionNotesCell,
    setBrumbyAttentionNotes,
  }
}
