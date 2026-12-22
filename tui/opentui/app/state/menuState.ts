/** @jsxImportSource @opentui/react */
import { useDistinctState } from '../../useDistinctState'
import { useRef,  } from 'react'
import { type PluginSurfaceId } from '../../../../lib/plugins/catalog'
import { useWorkspaceState } from '../../workspaceContext'
import { type AgentProvider, type Session } from '../../../../lib/types'
import { type PaneFocus } from '../types'

export type UseMenuStateContext = {
  workspaceCwd: string
}

export function useMenuState(ctx: UseMenuStateContext) {
  const {
    workspaceCwd,
  } = ctx

  const [focusedPane, setFocusedPane] = useWorkspaceState<PaneFocus>('focusedPane', 'sessions')
  const [providerMenuOpen, setProviderMenuOpen] = useDistinctState(false)
  const [providerMenuIndex, setProviderMenuIndex] = useDistinctState(0)
  const [themeMenuOpen, setThemeMenuOpen] = useDistinctState(false)
  const [transcriptViewMenuOpen, setTranscriptViewMenuOpen] = useDistinctState(false)
  const [transcriptViewMenuIndex, setTranscriptViewMenuIndex] = useDistinctState(0)
  const [commandPaletteOpen, setCommandPaletteOpen] = useDistinctState(false)
  const [commandPaletteQuery, setCommandPaletteQuery] = useDistinctState('')
  const [commandPaletteIndex, setCommandPaletteIndex] = useDistinctState(0)
  const [exitConfirmOpen, setExitConfirmOpen] = useDistinctState(false)
  const [exitCleanupInProgress, setExitCleanupInProgress] = useDistinctState(false)
  // The new-session folder picker: the Files plugin's view, asked to choose a directory.
  const folderPickerKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean | void) | null>(null)
  // The file the editor plugin opens on (its target), kept per workspace.
  const [editorInitialPath, setEditorInitialPath] = useWorkspaceState<string | null>('editorInitialPath', null)
  // 1-based, as every transcript reference and stack trace writes it; the editor
  // converts to its own 0-based cursor. Null means "no particular line", which
  // is not the same as line 1 — a file opened with no destination must restore
  // the reader's remembered place instead.
  const [editorInitialLine, setEditorInitialLine] = useWorkspaceState<number | null>('editorInitialLine', null)
  // New agent session modal: pick a folder (via the file picker in folder-select
  // mode) and provider before creating, instead of defaulting to the viewed cwd.
  const [newSessionModalOpen, setNewSessionModalOpen] = useDistinctState(false)
  const [newSessionProvider, setNewSessionProvider] = useDistinctState<AgentProvider>('claude')
  const [newSessionCwd, setNewSessionCwd] = useWorkspaceState<string>('newSessionCwd', workspaceCwd)
  const [newSessionBusy, setNewSessionBusy] = useDistinctState(false)
  const [folderPickerForNewSession, setFolderPickerForNewSession] = useDistinctState(false)
  const newSessionKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)
  // The plugin surface open as an overlay, if any (lib/plugins/catalog.ts).
  const [pluginOverlay, setPluginOverlay] = useDistinctState<PluginSurfaceId | null>(null)
  // Each plugin surface's open requests: how many, and the session the latest named.
  const [pluginOpenRequests, setPluginOpenRequests] = useDistinctState<Partial<Record<PluginSurfaceId, { count: number; session: Session | null }>>>({})
  const [pluginManagerOpen, setPluginManagerOpen] = useDistinctState(false)
  const pluginManagerKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => void) | null>(null)

  return {
    focusedPane, setFocusedPane, providerMenuOpen, setProviderMenuOpen, providerMenuIndex,
    setProviderMenuIndex, themeMenuOpen, setThemeMenuOpen, transcriptViewMenuOpen,
    setTranscriptViewMenuOpen, transcriptViewMenuIndex, setTranscriptViewMenuIndex,
    commandPaletteOpen, setCommandPaletteOpen, commandPaletteQuery, setCommandPaletteQuery,
    commandPaletteIndex, setCommandPaletteIndex, exitConfirmOpen, setExitConfirmOpen,
    exitCleanupInProgress, setExitCleanupInProgress, folderPickerKeyHandlerRef, editorInitialPath,
    setEditorInitialPath, editorInitialLine, setEditorInitialLine, newSessionModalOpen,
    setNewSessionModalOpen, newSessionProvider, setNewSessionProvider, newSessionCwd,
    setNewSessionCwd, newSessionBusy, setNewSessionBusy, folderPickerForNewSession,
    setFolderPickerForNewSession, newSessionKeyHandlerRef, pluginOverlay, setPluginOverlay,
    pluginOpenRequests, setPluginOpenRequests, pluginManagerOpen, setPluginManagerOpen,
    pluginManagerKeyHandlerRef,
  }
}
