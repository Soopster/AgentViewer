// Renderer-neutral pieces of the two views: what the keys act on and how a state reads.
import { beadTree, boardColumns, graphLayout, searchBeads, BOARD_COLUMNS, type Bead, type BeadIndex, type BeadState } from '../../lib/beads/model'
import { parseDuration } from '../../lib/beads/formulas'
import type { BeadOperation } from '../../lib/beads/operations'
import { parseQuickAdd } from '../../lib/beads/model'

export const TABS = ['Board', 'Graph', 'Epics', 'Timeline'] as const
export type Tab = (typeof TABS)[number]
export const STATE_TONE: Record<BeadState, 'green' | 'red' | 'amber' | 'dim' | 'violet' | 'cyan'> = {
  ready: 'cyan',
  blocked: 'red',
  active: 'amber',
  closed: 'green',
  deferred: 'dim',
  waiting: 'violet',
}
export const PRIORITY_TONE = ['red', 'amber', 'cyan', 'muted', 'dim'] as const

export function visibleIssues(issues: readonly Bead[], query: string, sessionId: string | null, mineOnly: boolean): Bead[] {
  const found = searchBeads(issues, query)
  return mineOnly && sessionId ? found.filter((bead) => bead.sessions.some((item) => item.sessionId === sessionId)) : found
}

/** The ids each tab lists, in the shape the cursor moves over: columns of rows. */
export function cursorGrid(
  tab: Tab,
  issues: readonly Bead[],
  index: BeadIndex,
  folded: ReadonlySet<string>,
  shown: ReadonlySet<string>,
  graphRoot?: string,
): string[][] {
  if (tab === 'Board') {
    const columns = boardColumns(issues, index)
    return BOARD_COLUMNS.map((key) =>
      columns[key]
        .filter((bead) => shown.has(bead.id))
        .slice(0, 200)
        .map((bead) => bead.id),
    )
  }
  if (tab === 'Graph') {
    const layout = graphLayout(issues, index, { root: graphRoot })
    return [...layout.layers, layout.loose].map((layer) => layer.filter((id) => shown.has(id)))
  }
  if (tab === 'Epics')
    return [
      beadTree(issues, index, folded)
        .filter((row) => shown.has(row.bead.id))
        .map((row) => row.bead.id),
    ]
  return [
    [...issues]
      .filter((bead) => shown.has(bead.id))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 100)
      .map((bead) => bead.id),
  ]
}

/** Moves within the grid, skipping empty columns and keeping the row where it can. */
export function moveCursor(grid: readonly string[][], selected: string | null, dx: number, dy: number): string | null {
  let column = grid.findIndex((ids) => selected !== null && ids.includes(selected))
  if (column < 0) return grid.find((ids) => ids.length)?.[0] ?? null
  let row = grid[column]!.indexOf(selected!)
  if (dx)
    for (let next = column + dx; next >= 0 && next < grid.length; next += dx)
      if (grid[next]!.length) {
        column = next
        break
      }
  const ids = grid[column]!
  row = Math.max(0, Math.min(ids.length - 1, row + dy))
  return ids[row] ?? selected
}

export type Prompt = 'new' | 'search' | 'comment' | 'dep' | 'close' | 'pour' | 'defer' | 'title' | 'description' | 'undep' | 'squash' | 'distill'
export const PROMPT_LABEL: Record<Prompt, string> = {
  new: 'New issue: title !1 #label type:bug @parent',
  search: 'Search',
  comment: 'Comment',
  dep: 'Blocked by (id)',
  close: 'Close: what was done',
  pour: 'Pour formula: name subject',
  defer: 'Defer for (3d, 2w; empty = until reopened)',
  title: 'Title',
  description: 'Description',
  undep: 'Remove blocker (id)',
  squash: 'Squash: summary of what the steps achieved',
  distill: 'Save these steps as a formula named',
}

/** What a submitted prompt line does. Null for `search`, which only filters. */
export function promptOperation(prompt: Prompt, line: string, selected: Bead | null): BeadOperation | null {
  const text = line.trim()
  if (prompt === 'new') {
    const quick = parseQuickAdd(text)
    return { type: 'create', issue: quick }
  }
  if (prompt === 'pour') {
    const [formula = '', ...rest] = text.split(/\s+/)
    const subject = rest.join(' ')
    return { type: 'pour', formula, vars: subject ? { name: subject, version: subject } : {} }
  }
  if (!selected || prompt === 'search') return null
  if (prompt === 'comment') return { type: 'comment', id: selected.id, text }
  if (prompt === 'title') return text ? { type: 'update', id: selected.id, patch: { title: text } } : null
  if (prompt === 'description') return { type: 'update', id: selected.id, patch: { description: text } }
  if (prompt === 'undep') return { type: 'dep-remove', id: selected.id, on: text }
  if (prompt === 'squash') return { type: 'squash', id: selected.id, summary: text }
  if (prompt === 'distill') return null
  if (prompt === 'dep') return { type: 'dep-add', id: selected.id, on: text }
  if (prompt === 'close') return { type: 'close', id: selected.id, reason: text }
  return { type: 'defer', id: selected.id, ...(text ? { until: Date.now() + parseDuration(text) } : {}) }
}
