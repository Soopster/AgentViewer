/** @jsxImportSource @opentui/react */
import { useCell } from '../../cell'
import { useDistinctState } from '../../useDistinctState'
import { useRef } from 'react'
import { useDisabledPlugins } from '../../../../lib/plugins/useDisabledPlugins'
import { useToasts } from '../../ToastOverlay'
import { useMenuState } from '../state/menuState'

const NO_TOASTS: ReturnType<typeof useToasts> = []

export type UseLoadingSessionsGroupContext = {
  workspaceCwd: string
  hasSessionList: boolean
}

export function useLoadingSessionsGroup(ctx: UseLoadingSessionsGroupContext) {
  const { workspaceCwd } = ctx

  const [loadingSessions, setLoadingSessions] = useDistinctState(!ctx.hasSessionList)
  const loadingDetailCell = useCell(false),
    setLoadingDetail = loadingDetailCell.set
  const errorCell = useCell<string | null>(null),
    setError = errorCell.set
  const notificationToasts = useToasts()
  const {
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
  } = useMenuState({
    workspaceCwd,
  })
  const disabledPlugins = useDisabledPlugins()
  const toasts = disabledPlugins.has('toasts') ? NO_TOASTS : notificationToasts
  const pluginOverlayKeyHandlerRef = useRef<((key: { name: string; ctrl: boolean; shift: boolean; sequence: string }) => boolean | void) | null>(null)
  // The bridge panels are the bridges plugin's; the bridges and routing are the composer's.
  const channelBridgeOpen = pluginOverlay === 'channel-bridge'
  // Global Channel Bridge binding: when on, the main composer's send routes to
  // the live `claude` CLI session instead of the active provider (mirrors the
  // web "route composer through bridge" toggle).
  const [routeComposerToBridge, setRouteComposerToBridge] = useDistinctState(false)
  const routeComposerToBridgeRef = useRef(false)
  // IDE bridge — third Claude composer flow (brumby hosts a Claude Code IDE
  // endpoint a `claude` CLI connects to; see channels/brumby-ide.ts).
  // When on, the main composer pushes its line as an @file mention into the
  // connected `claude` session instead of sending a provider turn.
  const [routeComposerToIde, setRouteComposerToIde] = useDistinctState(false)
  const routeComposerToIdeRef = useRef(false)

  return {
    loadingSessions,
    setLoadingSessions,
    loadingDetailCell,
    setLoadingDetail,
    errorCell,
    setError,
    toasts,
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
    disabledPlugins,
    pluginOverlayKeyHandlerRef,
    channelBridgeOpen,
    routeComposerToBridge,
    setRouteComposerToBridge,
    routeComposerToBridgeRef,
    routeComposerToIde,
    setRouteComposerToIde,
    routeComposerToIdeRef,
  }
}
