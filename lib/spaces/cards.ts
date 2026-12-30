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
