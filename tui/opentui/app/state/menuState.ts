/** @jsxImportSource @opentui/react */
import { useDistinctState } from '../../useDistinctState'
import { useRef } from 'react'
import { type PluginSurfaceId } from '../../../../lib/plugins/catalog'
import { useWorkspaceState, useWorkspaceCell } from '../../workspaceContext'
import { type AgentProvider, type Session } from '../../../../lib/types'
import { type PaneFocus } from '../types'
import { useCell } from '../../cell'
import { EMPTY_COMMAND_PALETTE } from '../commandPaletteState'

export type UseMenuStateContext = {
  workspaceCwd: string
}

export function useMenuState(ctx: UseMenuStateContext) {
  const { workspaceCwd } = ctx

  const [focusedPane, setFocusedPane] = useWorkspaceState<PaneFocus>('focusedPane', 'sessions')
  const providerMenuOpenCell = useCell(false),
    setProviderMenuOpen = providerMenuOpenCell.set
  const providerMenuIndex = useCell(0),
    setProviderMenuIndex = providerMenuIndex.set
  const [themeMenuOpen, setThemeMenuOpen] = useDistinctState(false)
  const transcriptViewMenuOpenCell = useCell(false),
    setTranscriptViewMenuOpen = transcriptViewMenuOpenCell.set
  const transcriptViewMenuIndexCell = useCell(0),
    setTranscriptViewMenuIndex = transcriptViewMenuIndexCell.set
  const commandPaletteOpenCell = useCell(false),
    setCommandPaletteOpen = commandPaletteOpenCell.set
  const commandPalette = useCell(EMPTY_COMMAND_PALETTE)
  const exitConfirmOpenCell = useCell(false),
    setExitConfirmOpen = exitConfirmOpenCell.set
  const exitCleanupInProgressCell = useCell(false),
    setExitCleanupInProgress = exitCleanupInProgressCell.set
  // The new-session folder picker: the Files plugin's view, asked to choose a directory.
  const folderPickerKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean | void) | null>(null)
  // The file the editor plugin opens on (its target), kept per workspace.
  const editorInitialPathCell = useWorkspaceCell<string | null>('editorInitialPath', null),
    setEditorInitialPath = editorInitialPathCell.set
  // 1-based, as every transcript reference and stack trace writes it; the editor
  // converts to its own 0-based cursor. Null means "no particular line", which
  // is not the same as line 1 — a file opened with no destination must restore
  // the reader's remembered place instead.
  const editorInitialLineCell = useWorkspaceCell<number | null>('editorInitialLine', null),
    setEditorInitialLine = editorInitialLineCell.set
  // New agent session modal: pick a folder (via the file picker in folder-select
  // mode) and provider before creating, instead of defaulting to the viewed cwd.
  const [newSessionModalOpen, setNewSessionModalOpen] = useDistinctState(false)
  const newSessionProviderCell = useCell<AgentProvider>('claude'),
    setNewSessionProvider = newSessionProviderCell.set
  const newSessionCwdCell = useWorkspaceCell<string>('newSessionCwd', workspaceCwd),
    setNewSessionCwd = newSessionCwdCell.set
  const newSessionBusyCell = useCell(false),
    setNewSessionBusy = newSessionBusyCell.set
  const [folderPickerForNewSession, setFolderPickerForNewSession] = useDistinctState(false)
  const newSessionKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)
  // The plugin surface open as an overlay, if any (lib/plugins/catalog.ts).
  const [pluginOverlay, setPluginOverlay] = useDistinctState<PluginSurfaceId | null>(null)
  // Each plugin surface's open requests: how many, and the session the latest named.
  const pluginOpenRequestsCell = useCell<Partial<Record<PluginSurfaceId, { count: number; session: Session | null }>>>({}),
    setPluginOpenRequests = pluginOpenRequestsCell.set
  const pluginManagerOpenCell = useCell(false),
    setPluginManagerOpen = pluginManagerOpenCell.set
  const pluginManagerKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)

  return {
    focusedPane,
    setFocusedPane,
    providerMenuOpenCell,
    setProviderMenuOpen,
    providerMenuIndex,
    setProviderMenuIndex,
    themeMenuOpen,
    setThemeMenuOpen,
    transcriptViewMenuOpenCell,
    setTranscriptViewMenuOpen,
    transcriptViewMenuIndexCell,
    setTranscriptViewMenuIndex,
    commandPaletteOpenCell,
    setCommandPaletteOpen,
    commandPalette,
    exitConfirmOpenCell,
    setExitConfirmOpen,
    exitCleanupInProgressCell,
    setExitCleanupInProgress,
    folderPickerKeyHandlerRef,
    editorInitialPathCell,
    setEditorInitialPath,
    editorInitialLineCell,
    setEditorInitialLine,
    newSessionModalOpen,
    setNewSessionModalOpen,
    newSessionProviderCell,
    setNewSessionProvider,
    newSessionCwdCell,
    setNewSessionCwd,
    newSessionBusyCell,
    setNewSessionBusy,
    folderPickerForNewSession,
    setFolderPickerForNewSession,
    newSessionKeyHandlerRef,
    pluginOverlay,
    setPluginOverlay,
    pluginOpenRequestsCell,
    setPluginOpenRequests,
    pluginManagerOpenCell,
    setPluginManagerOpen,
    pluginManagerKeyHandlerRef,
  }
}
