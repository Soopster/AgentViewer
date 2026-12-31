import type { WindowDirection } from './windowLayout'

/** Closing another frame preserves the focused view, even as indices shift. */
export function focusAfterWindowClose(focused: number | null, closing: number, count: number): number | null {
  if (focused === null || focused >= count || closing < 0 || closing >= count) return focused
  if (focused !== closing) return focused > closing ? focused - 1 : focused
  return count > 1 ? Math.min(closing, count - 2) : null
}

export type WindowControlAction =
  | 'move-workspace'
  | 'focus'
  | 'manage'
  | 'zoom'
  | 'fullscreen'
  | 'resize'
  | 'swap'
  | 'tab'
  | 'detach'
  | 'float'
  | 'close'
  | 'close-others'
  | 'close-others'
  | 'layout'
  | 'split-columns'
  | 'split-rows'
  | 'shrink'
  | 'grow'
  | 'reader-shrink'
  | 'reader-grow'
  | 'row-shrink'
  | 'row-grow'
  | 'equalize'
  | 'undo'
  | 'menu'

export type WindowControlContext = { floating: boolean; tabbed: boolean; canTab: boolean; zoomed: boolean; others: boolean }
export const WINDOW_CONTROL_ACTIONS: ReadonlyArray<{
  id: WindowControlAction
  label: string
  keys?: string
  resize?: true
  available?: (context: WindowControlContext) => boolean
}> = [
  { id: 'focus', label: 'Focus window' },
  { id: 'move-workspace', label: 'Move to workspace…' },
  { id: 'manage', label: 'Manage windows', keys: '⌃K w' },
  { id: 'fullscreen', label: 'Fullscreen window' },
  { id: 'zoom', label: 'Zoom / restore', keys: 'm' },
  { id: 'resize', label: 'Resize…', available: (c) => !c.floating && !c.zoomed },
  { id: 'swap', label: 'Swap direction…', available: (c) => !c.floating && !c.zoomed },
  { id: 'tab', label: 'Tab with previous window', available: (c) => c.canTab },
  { id: 'detach', label: 'Detach shown tab', available: (c) => c.tabbed },
  { id: 'float', label: 'Float / dock' },
  { id: 'layout', label: 'Window layout…' },
  { id: 'split-columns', label: 'Split this window right', available: (c) => !c.floating && !c.zoomed },
  { id: 'split-rows', label: 'Split this window below', available: (c) => !c.floating && !c.zoomed },
  { id: 'close', label: 'Close window' },
  { id: 'close-others', label: 'Close other windows', available: (c) => c.others },
  { id: 'shrink', label: 'Shrink focused pane', keys: '[', resize: true },
  { id: 'grow', label: 'Grow focused pane', keys: ']', resize: true },
  { id: 'reader-shrink', label: 'Shrink focused pane', keys: '<', resize: true },
  { id: 'reader-grow', label: 'Grow focused pane', keys: '>', resize: true },
  { id: 'row-shrink', label: 'Shrink grid top row', keys: '-', resize: true },
  { id: 'row-grow', label: 'Grow grid top row', keys: '+', resize: true },
  { id: 'equalize', label: 'Equalize sizes', keys: '=', resize: true },
  { id: 'undo', label: 'Undo window change', keys: 'u' },
  { id: 'menu', label: 'Window menu', keys: 'space' },
]

/**
 * The ⌃B key that does what a window-menu entry does, shown beside the entry so
 * the menu teaches the keyboard. Checked against the chord table by
 * windowingAuditSmoke, so a rebound chord cannot leave a stale hint behind.
 */
export const WINDOW_MENU_CHORDS: Partial<Record<WindowControlAction, string>> = {
  'split-columns': '%',
  'split-rows': '"',
  zoom: 'm',
  float: 'f',
  tab: 't',
  detach: '!',
  layout: 'w',
  close: 'x',
  focus: 'o',
  swap: '⇧←',
  shrink: '[',
  grow: ']',
  'reader-shrink': '<',
  'reader-grow': '>',
  'row-shrink': '-',
  'row-grow': '+',
  equalize: '=',
  undo: 'u',
}
export const windowMenuHint = (id: WindowControlAction): string | undefined => {
  const chord = WINDOW_MENU_CHORDS[id]
  return chord ? `⌃B ${chord}` : WINDOW_CONTROL_ACTIONS.find((action) => action.id === id)?.keys
}

export const WINDOW_MENU_ACTIONS: readonly WindowControlAction[] = [
  'focus',
  'manage',
  'split-columns',
  'split-rows',
  'zoom',
  'fullscreen',
  'resize',
  'swap',
  'tab',
  'detach',
  'float',
  'move-workspace',
  'layout',
  'close-others',
  'close',
]
export const WINDOW_RESIZE_ACTIONS: readonly WindowControlAction[] = ['shrink', 'grow', 'reader-shrink', 'reader-grow', 'row-shrink', 'row-grow', 'equalize']
export const WINDOW_MANAGEMENT_HINT = 'arrows focus · shift+arrows swap · tab/1–9 select'
export const WINDOW_MANAGEMENT_ACTION_HINT = WINDOW_CONTROL_ACTIONS.filter(
  (action) => action.keys && !['manage', 'row-shrink', 'row-grow', 'reader-shrink', 'reader-grow'].includes(action.id),
)
  .map((action) => `${action.keys} ${action.label.toLowerCase()}`)
  .join(' · ')

type ControlKey = { name: string; sequence: string; ctrl: boolean; shift: boolean; option?: boolean; meta?: boolean }
export function windowManagementKey(
  key: ControlKey,
):
  | { kind: 'exit' }
  | { kind: 'select'; number: number }
  | { kind: 'cycle'; direction: 1 | -1 }
  | { kind: 'direction'; direction: WindowDirection; swap: boolean }
  | { kind: 'action'; action: WindowControlAction }
  | null {
  if (key.name === 'escape' || key.name === 'return' || (key.ctrl && ['c', 'g'].includes(key.name))) return { kind: 'exit' }
  if (key.ctrl || key.option || key.meta) return null
  if (['left', 'right', 'up', 'down'].includes(key.name)) return { kind: 'direction', direction: key.name as WindowDirection, swap: key.shift }
  if (key.name === 'tab') return { kind: 'cycle', direction: key.shift ? -1 : 1 }
  if (/^[0-9]$/.test(key.sequence)) return { kind: 'select', number: Number(key.sequence) }
  const pressed = key.name === 'space' ? 'space' : key.sequence || key.name
  const action = WINDOW_CONTROL_ACTIONS.find((action) => action.keys === pressed)
  return action ? { kind: 'action', action: action.id } : null
}

export type ControlWindow = {
  key: string
  number: number
  title: string
  focused: boolean
  rect: { x: number; y: number; width: number; height: number }
}
