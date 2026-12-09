import { tuiGlyph, tuiIcon } from '../icons'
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
let chromeIconSet: ViewIconSet | undefined
export function setChromeText(title: ViewRailTitle, sort: ViewRailSortLabels, queue: ViewQueueMarker, fold: ViewTaskFold, iconSet?: ViewIconSet): void {
  chromeIconSet = iconSet
  railTitle = title
  railSortLabels = sort
  queueMarker = queue
  taskFold = fold
}
export const queueEntryMarker = (index: number) => queueMarker === 'numbers' ? `${index + 1}.` : queueMarker === 'bullets' ? '•' : tuiGlyph(chromeIconSet, '›')
export const taskFoldMarker = (open: boolean) => taskFold === 'chevrons' ? (open ? tuiIcon(chromeIconSet, 'chevron-down', 'v') : tuiIcon(chromeIconSet, 'tree-closed', '›')) : taskFold === 'signs' ? (open ? '-' : '+') : tuiGlyph(chromeIconSet, open ? '▾' : '▸')
export const railTitleText = () => RAIL_TITLES[railTitle]
export const railSortText = (sort: 'project' | 'time') => SORT_WORDS[railSortLabels][sort]
