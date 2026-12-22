// What a callback may read from a section below its own. See OpenTuiWorkspace.
import type { Session } from '../../../../lib/types'
import type { InteractionState } from './interaction'
import type { ComposerModel } from './composer'
import type { WindowGeometry } from './geometry'
import type { ReaderGeometry } from './reader'
import type { SessionActions } from './sessionActions'
import type { SessionCreation } from './creation'
import type { ComposerSending } from './sending'
import type { ReaderPosition } from './position'
import type { Presentation } from './presentation'
import type { WindowLayouts } from './layouts'
import type { PluginHost } from './pluginCommands'
import type { PluginServices } from './services'
import type { WindowMoves } from './arrangement'
import type { WindowFocus } from './focus'
import type { KeyRouting } from './keys'
import type { WindowOverview } from './windowOverview'
import type { WindowRendering } from './rendering'

export interface Later {
  foregroundLoadInFlightRef: InteractionState['foregroundLoadInFlightRef']
  pendingForegroundLoadRef: InteractionState['pendingForegroundLoadRef']
  orderedWindowKeys: ComposerModel['orderedWindowKeys']
  reconciledSplitTree: WindowGeometry['reconciledSplitTree']
  windowItems: WindowGeometry['windowItems']
  floatingKey: WindowGeometry['floatingKey']
  liveWindowStacks: WindowGeometry['liveWindowStacks']
  floatingItem: WindowGeometry['floatingItem']
  windowStackFor: WindowGeometry['windowStackFor']
  windowItemKey: WindowGeometry['windowItemKey']
  focusedWindowItem: WindowGeometry['focusedWindowItem']
  openBrowsedSession: WindowGeometry['openBrowsedSession']
  readBrowsedSession: WindowGeometry['readBrowsedSession']
  textareaInnerWidth: WindowGeometry['textareaInnerWidth']
  composerWindowInputWidth: WindowGeometry['composerWindowInputWidth']
  refreshSessions: ReaderGeometry['refreshSessions']
  refreshSelectedSessionDetail: ReaderGeometry['refreshSelectedSessionDetail']
  pushClaudeControl: SessionActions['pushClaudeControl']
  setClaudeComposerPermissionMode: SessionActions['setClaudeComposerPermissionMode']
  prepareCreatedSessionForComposer: SessionCreation['prepareCreatedSessionForComposer']
  openCoordinationAgentSession: SessionCreation['openCoordinationAgentSession']
  sendComposerMessage: ComposerSending['sendComposerMessage']
  runningRegistryByKeyRef: ComposerSending['runningRegistryByKeyRef']
  showNotice: ReaderPosition['showNotice']
  showToggleOutcome: Presentation['showToggleOutcome']
  checkpointWindowLayout: Presentation['checkpointWindowLayout']
  rememberClosedWindow: WindowLayouts['rememberClosedWindow']
  closeSplitPane: WindowLayouts['closeSplitPane']
  runPluginCommand: PluginHost['runPluginCommand']
  // Written out: read from its section, this one's type would depend on itself.
  runPluginCommandId: (id: string, session?: Session | null) => void
  sessionPr: PluginHost['sessionPr']
  pluginServiceGaps: PluginServices['pluginServiceGaps']
  closeFolderPicker: PluginServices['closeFolderPicker']
  openEditorAt: (path: string | null, line: number | null) => void
  pluginSelectedDetail: PluginServices['pluginSelectedDetail']
  commitWindowKeys: WindowMoves['commitWindowKeys']
  activateWindowTab: WindowMoves['activateWindowTab']
  closeWindowTab: WindowMoves['closeWindowTab']
  closeFloatingWindow: WindowMoves['closeFloatingWindow']
  shownFirstWindowKeys: WindowMoves['shownFirstWindowKeys']
  dropSessionInWindow: WindowMoves['dropSessionInWindow']
  applySplitOrientation: WindowMoves['applySplitOrientation']
  focusSplitPane: WindowFocus['focusSplitPane']
  focusReaderFromSplit: WindowFocus['focusReaderFromSplit']
  toggleWindowZoom: WindowFocus['toggleWindowZoom']
  pickWindowTarget: WindowFocus['pickWindowTarget']
  executeCommandPalette: KeyRouting['executeCommandPalette']
  setRecentWindowsOnly: WindowOverview['setRecentWindowsOnly']
  focusPreviousWindow: WindowOverview['focusPreviousWindow']
  openRecentWindows: WindowOverview['openRecentWindows']
  openMoveWorkspaceMenu: WindowOverview['openMoveWorkspaceMenu']
  splitFocusedWindow: WindowOverview['splitFocusedWindow']
  resizeTreeWindow: WindowOverview['resizeTreeWindow']
  focusedControlKey: WindowOverview['focusedControlKey']
  enterWindowControls: WindowOverview['enterWindowControls']
  openWindowControlMenu: WindowOverview['openWindowControlMenu']
  composerAttachmentLabel: WindowOverview['composerAttachmentLabel']
  paneResize: WindowRendering['paneResize']
}
