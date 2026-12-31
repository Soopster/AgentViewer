// What a TUI plugin view may import from the host. Plugins reach shared
// presentation primitives through this module only, never App.tsx or another
// root module, so the host can change its internals without breaking them.
export { PopoverDetachButton, popoverFrameCells, popoverRootProps } from '../dockedPopover'
export { startWorker, type TuiWorker } from '../workerProcess'
export { pluginService } from '../pluginServices'
export { localReviewTransport } from './reviewTransport'
export { createIdleStop } from '../../../lib/idleWorker'
export type { TuiThemePalette } from '../../theme'
export type {
  TuiPluginView,
  TuiPluginViewProps,
  TuiPluginServices,
  TuiPluginKeyEvent,
  TuiPluginCapture,
  TuiPluginWidget,
  TuiPluginWidgetProps,
} from './pluginTypes'
export { useWorkspaceContext, useWorkspaceState } from '../workspaceContext'
export { createScrollVelocityState, velocityScrollStep } from '../scrollVelocity'
export { createSidebarSessionSearch } from '../sidebarSessionSearch'
export { filterComposerMentionEntries, type ComposerMentionFileEntry } from '../composerMentionRanking'
export { detectCodeFiletypeFromPath } from '../../../lib/codeLanguages'
export { MODAL_CONTENT_Z_INDEX } from '../layers'
export { getProviderAccent } from '../../theme'
export { useCell, drawn } from '../cell'
export { actionPointer, cellPointer, textPointer } from '../pointer'
export { fitText, joinMeta } from '../textLayout'
export { iconSetSegmentCaps, SEGMENT_CAPS, tuiFileIcon, tuiGitStatusIcon, tuiGlyph, tuiIcon, tuiTreeMarker, type TuiIconName } from '../icons'
export { tuiIcons, useTuiIcons, useTuiIconSet, useTuiPopupIconSet, type TuiIcons } from '../iconContext'
export { isCtrlKey, isShiftedKey } from '../shortcutKeys'
export { normalizeBrowserUrl, openExternalUrl, terminalBrowserCommand, terminalBrowserEnabled } from '../terminalBrowser'
export { sessionIdentityKey } from '../sessionIdentity'

// Read on a timer with `usePolledRead`, never a bare interval: it renders only when the answer differs.
export { steady, usePolledRead, useSteadyState } from '../../../lib/plugins/steady'
export { createPluginResourceScope } from '../../../lib/plugins/lifecycle'
export type { TuiComposerAccessoryProps } from './composerPlugins'

export { composerKeyBindings } from '../app/composerInput'
export { renderInlineTextSegments } from '../app/inlineText'

export { ToastOverlay, useToasts } from '../ToastOverlay'
export { toBmpSafe } from '../bmp'

export { ShortcutHelp, type ShortcutHelpGroup } from './ShortcutHelp'

export { SpanText } from '../SpanText'
export { WindowedRows } from '../WindowedRows'
export {
  ClickableTabs,
  fieldMouse,
  KeyButton,
  KeyDispatchProvider,
  KeyHints,
  KeyPrompt,
  menuRowMouse,
  pressKeysLater,
  pickByArrows,
  selectMouse,
  keyFromLabel,
  parseKeyHints,
  rowMouse,
  useKeyDispatch,
  wheelKeys,
  type KeyDispatch,
  type SyntheticKey,
} from '../mouseKeys'
export { useWindowVisible } from '../windowActivity'
export { AnimatedCells, CellHost, ClockCells, LiveCells, useBeatValue, type CellSpan } from '../app/cellAnimation'
export { useStableEvent } from '../useStableEvent'
