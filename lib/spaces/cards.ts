/** Workspaces laid out as cards, in both apps: which rows share a line, and where an arrow key goes. No Node imports. */
type Row = { id: string; workspace: unknown }
export type CardDirection = 'up' | 'down' | 'left' | 'right'

/** Positions in `rows`, line by line: a space's heading on its own, then its workspaces `columns` at a time. */
export function cardLines(rows: readonly Row[], columns: number): number[][] {
  const lines: number[][] = []
  rows.forEach((row, position) => {
    const line = lines.at(-1)
    if (row.workspace && line && rows[line[0]!]!.workspace && line.length < columns) line.push(position)
    else lines.push([position])
  })
  return lines
}

/** Left and right go through the cards in order; up and down keep the column, stopping at headings on the way. */
export function cardStep(rows: readonly Row[], columns: number, index: number, direction: CardDirection): number {
  if (direction === 'left' || direction === 'right') return Math.max(0, Math.min(rows.length - 1, index + (direction === 'left' ? -1 : 1)))
  const lines = cardLines(rows, columns)
  const at = lines.findIndex((line) => line.includes(index))
  const line = lines[at + (direction === 'up' ? -1 : 1)]
  if (!line) return index
  return line[Math.min(lines[at]!.indexOf(index), line.length - 1)]!
}

/**
 * What a tile is headed: the space only where there are several, and a workspace's own name only where it says something.
 * A workspace that was never named has a number, which means nothing without a word beside it.
 */
export function tileHeading(space: string, workspace: string, siblings: number, spaces: number): { space: string | null; name: string | null } {
  const numbered = /^\d+$/.test(workspace)
  // A label that tells two folders apart ends in a slash, and another follows it here.
  const label = space.replace(/\/$/, '')
  if (siblings === 1 && numbered) return { space: label, name: null }
  if (spaces > 1) return { space: label, name: workspace }
  return { space: null, name: numbered ? `Workspace ${workspace}` : workspace }
}

/**
 * What a session was first asked, as one paragraph; '' where its title says all of it. An unnamed session's title is
 * that same text, so it is left out only when the title fits in `room` characters: cut short, the rest is news.
 */
export function firstAsked(firstPrompt: string | undefined, title: string, room: number): string {
  const text = (firstPrompt ?? '')
    .slice(0, 600)
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
  return text.length <= room && title.replace(/…$/, '').trim().endsWith(text) ? '' : text
}

/** Columns that suit an overview of `count` workspaces, before the room there is cuts them down. */
export const overviewColumns = (count: number): number => (count <= 3 ? Math.max(1, count) : count === 4 ? 2 : count <= 9 ? 3 : 4)

/**
 * An arrow key in the overview. Each tile is a workspace and then its windows: `sizes` says how many stops each has.
 * Up and down go through a workspace's windows and on to the tile above or below; left and right go to its neighbours.
 */
export function overviewStep(sizes: readonly number[], columns: number, index: number, direction: CardDirection): number {
  const starts = sizes.map((_, tile) => sizes.slice(0, tile).reduce((sum, size) => sum + size, 0))
  const at = Math.max(
    0,
    starts.findLastIndex((start) => start <= index),
  )
  const last = sizes.length - 1
  if (last < 0) return 0
  if (direction === 'left' || direction === 'right') return starts[Math.max(0, Math.min(last, at + (direction === 'left' ? -1 : 1)))]!
  if (direction === 'up') {
    if (index > starts[at]!) return index - 1
    return at >= columns ? starts[at - columns]! + sizes[at - columns]! - 1 : index
  }
  if (index < starts[at]! + sizes[at]! - 1) return index + 1
  // A short last line is reached from any column.
  return Math.floor(at / columns) < Math.floor(last / columns) ? starts[Math.min(last, at + columns)]! : index
}

/** The part of `items` that fits `room` lines and holds the one at `at`. */
export function shownAround<Item>(items: readonly Item[], room: number, at: number): readonly Item[] {
  const top = Math.max(0, Math.min(at - room + 1, items.length - room))
  return items.slice(top, top + Math.max(0, room))
}
