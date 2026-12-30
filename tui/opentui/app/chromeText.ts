import { tuiGlyph, tuiIcon } from '../icons'
import { DEFAULT_RAIL_GLYPHS, railFoldGlyph, type RailGlyphs } from './railGlyphs'
import type { ViewIconSet, ViewQueueMarker, ViewRailSortLabels, ViewRailTitle, ViewTaskFold } from '../../viewSpec'

const RAIL_TITLES: Record<ViewRailTitle, string> = { sessions: 'SESSIONS', chats: 'CHATS', threads: 'THREADS', work: 'WORK' }
const SORT_WORDS: Record<ViewRailSortLabels, { project: string; time: string }> = {
  words: { project: 'by project', time: 'recent' },
  short: { project: 'proj', time: 'time' },
  icon: { project: '', time: '' },
}

// Module state: the rail's header and sort toggle draw in the root's render, and the view's
// choice is written there first (as `setToolColorMode` does for tool colours).
let railTitle: ViewRailTitle = 'sessions'
let railSortLabels: ViewRailSortLabels = 'words'
let queueMarker: ViewQueueMarker = 'numbers'
let taskFold: ViewTaskFold = 'triangles'
let wording: 'default' | 'brief' = 'default'
export const setWording = (next: 'default' | 'brief') => {
  wording = next
}
export const isBriefWording = () => wording === 'brief'
/** The pager above a window that holds only its latest cards. */
export const earlierMessagesText = (count: number, hint: string): string =>
  wording === 'brief' ? `↑ ${count} earlier` : `↑ ${count} earlier message${count === 1 ? '' : 's'} — ${hint}`
let railGlyphsInUse: RailGlyphs = DEFAULT_RAIL_GLYPHS
export const setChromeRail = (glyphs: RailGlyphs) => {
  railGlyphsInUse = glyphs
}
/** The open-fold mark that ends the rail's provider badge. */
export const railBadgeArrow = () => railFoldGlyph(false, chromeIconSet, railGlyphsInUse)
let placeholderMode: 'default' | 'minimal' | 'none' = 'default'
export const setPlaceholderMode = (next: 'default' | 'minimal' | 'none') => {
  placeholderMode = next
}
/** The composer's hint, as the view has it: the provider's suggestion, a bare prompt, or nothing. */
export const composerPlaceholderText = (suggested: string, mode = placeholderMode): string =>
  mode === 'none' ? '' : mode === 'minimal' && suggested ? 'Message…' : suggested
let chromeIconSet: ViewIconSet | undefined
export function setChromeText(title: ViewRailTitle, sort: ViewRailSortLabels, queue: ViewQueueMarker, fold: ViewTaskFold, iconSet?: ViewIconSet): void {
  chromeIconSet = iconSet
  railTitle = title
  railSortLabels = sort
  queueMarker = queue
  taskFold = fold
}
export const queueEntryMarker = (index: number) =>
  queueMarker === 'numbers' ? `${index + 1}.` : queueMarker === 'bullets' ? '•' : tuiGlyph(chromeIconSet, '›')
export const taskFoldMarker = (open: boolean) =>
  taskFold === 'chevrons'
    ? open
      ? tuiIcon(chromeIconSet, 'chevron-down', 'v')
      : tuiIcon(chromeIconSet, 'tree-closed', '›')
    : taskFold === 'signs'
      ? open
        ? '-'
        : '+'
      : tuiGlyph(chromeIconSet, open ? '▾' : '▸')
export const railTitleText = (title = railTitle) => RAIL_TITLES[title]
export const railSortText = (sort: 'project' | 'time') => SORT_WORDS[railSortLabels][sort]
