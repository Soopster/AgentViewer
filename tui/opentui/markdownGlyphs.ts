import type { ViewCardBorder, ViewIconSet, ViewTaskMarkers } from '../viewSpec'
import type { TuiThemePalette } from '../theme'
import type { ViewSpec } from '../viewSpec'
import { tuiGlyph } from './icons'

const TASK_MARKERS: Record<ViewTaskMarkers, { unchecked: string; checked: string }> = {
  box: { unchecked: '\u2610', checked: '\u2611' },
  brackets: { unchecked: '[ ]', checked: '[x]' },
  circles: { unchecked: '\u25cb', checked: '\u25cf' },
}

const TABLE_RULES: Record<ViewCardBorder, { h: string; top: [string, string, string]; mid: [string, string, string]; bottom: [string, string, string] }> = {
  single: { h: '─', top: ['┌', '┬', '┐'], mid: ['├', '┼', '┤'], bottom: ['└', '┴', '┘'] },
  rounded: { h: '─', top: ['╭', '┬', '╮'], mid: ['├', '┼', '┤'], bottom: ['╰', '┴', '╯'] },
  double: { h: '═', top: ['╔', '╦', '╗'], mid: ['╠', '╬', '╣'], bottom: ['╚', '╩', '╝'] },
  heavy: { h: '━', top: ['┏', '┳', '┓'], mid: ['┣', '╋', '┫'], bottom: ['┗', '┻', '┛'] },
}

// Module state, like the tool-colour mode: markdown draws far below the root, so the view's choice
// is written during the root's render and read by each markdown block as it draws.
let taskMarkers: ViewTaskMarkers = 'box'
let tableBorder: ViewCardBorder = 'single'
let innerTables = false
export const markdownInnerTables = () => innerTables
let taskIconSet: ViewIconSet | undefined
export function setMarkdownGlyphs(markers: ViewTaskMarkers, border: ViewCardBorder, iconSet?: ViewIconSet, inner = false): void {
  innerTables = inner
  taskIconSet = iconSet
  taskMarkers = markers
  tableBorder = border
}
type MarkdownPanels = Pick<ViewSpec, 'codeBlocks' | 'tableLayout'> & { theme: TuiThemePalette | null }
let panels: MarkdownPanels = { codeBlocks: 'plain', tableLayout: 'grid', theme: null }
export const markdownPanels = () => panels
/** The same object while nothing changed, so a drawn block is not built again. */
export function setMarkdownPanels(codeBlocks: ViewSpec['codeBlocks'], tableLayout: ViewSpec['tableLayout'], theme: TuiThemePalette): void {
  if (panels.codeBlocks !== codeBlocks || panels.tableLayout !== tableLayout || panels.theme !== theme) panels = { codeBlocks, tableLayout, theme }
}
/** The checkboxes in the icon set's form: `☐ ☑` and `○ ●` map to its own, `[ ] [x]` stay text. */
export const markdownTaskMarkers = () => {
  const { unchecked, checked } = TASK_MARKERS[taskMarkers]
  return { unchecked: tuiGlyph(taskIconSet, unchecked), checked: tuiGlyph(taskIconSet, checked) }
}
export const markdownTableBorder = () => tableBorder
export const markdownTableRules = () => TABLE_RULES[tableBorder]
