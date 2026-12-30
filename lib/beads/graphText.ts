// The layered dependency graph drawn on a character grid (the terminal's view).
// Nodes sit in columns by layer; edges leave a node's right side, turn in the
// gutter before the next column and enter their target from the left.

import type { GraphLayout } from './model'

export type GraphCell = { text: string; node?: string; critical: boolean; edge: boolean }
export type GraphText = { rows: GraphCell[][]; width: number; positions: Map<string, { x: number; y: number; layer: number }> }

const UP = 1,
  DOWN = 2,
  LEFT = 4,
  RIGHT = 8
const LINES: Record<number, string> = {
  [LEFT | RIGHT]: '─',
  [LEFT]: '─',
  [RIGHT]: '─',
  [UP | DOWN]: '│',
  [UP]: '│',
  [DOWN]: '│',
  [DOWN | RIGHT]: '╭',
  [DOWN | LEFT]: '╮',
  [UP | RIGHT]: '╰',
  [UP | LEFT]: '╯',
  [UP | DOWN | RIGHT]: '├',
  [UP | DOWN | LEFT]: '┤',
  [LEFT | RIGHT | DOWN]: '┬',
  [LEFT | RIGHT | UP]: '┴',
  [UP | DOWN | LEFT | RIGHT]: '┼',
}

export function drawGraph(layout: GraphLayout, label: (id: string) => string, options: { nodeWidth?: number; gutter?: number } = {}): GraphText {
  const nodeWidth = options.nodeWidth ?? 24,
    gutter = options.gutter ?? 6
  const positions = new Map<string, { x: number; y: number; layer: number }>()
  layout.layers.forEach((layer, at) => layer.forEach((id, row) => positions.set(id, { x: at * (nodeWidth + gutter), y: row * 2, layer: at })))
  const height = Math.max(0, ...layout.layers.map((layer) => layer.length * 2 - 1))
  const width = layout.layers.length ? layout.layers.length * (nodeWidth + gutter) - gutter : 0
  const bits = Array.from({ length: height }, () => new Array<number>(width).fill(0))
  const hot = Array.from({ length: height }, () => new Array<boolean>(width).fill(false))
  const mark = (x: number, y: number, value: number, critical: boolean) => {
    if (bits[y]?.[x] === undefined) return
    bits[y]![x]! |= value
    if (critical) hot[y]![x] = true
  }
  for (const edge of layout.edges) {
    const from = positions.get(edge.from),
      to = positions.get(edge.to)
    if (!from || !to || to.layer <= from.layer) continue
    const start = from.x + nodeWidth,
      turn = to.x - Math.ceil(gutter / 2),
      end = to.x - 1
    // A long edge runs along its source row, or along the blank row under it, so it never crosses a node.
    const lane = to.layer - from.layer > 1 && from.y + 1 < height ? from.y + 1 : from.y
    const bend = start + 1
    const horizontal = (x1: number, x2: number, y: number) => {
      for (let x = x1; x <= x2; x++) mark(x, y, (x > x1 ? LEFT : 0) | (x < x2 ? RIGHT : 0), edge.critical)
    }
    const vertical = (x: number, y1: number, y2: number) => {
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) mark(x, y, (y > Math.min(y1, y2) ? UP : 0) | (y < Math.max(y1, y2) ? DOWN : 0), edge.critical)
    }
    mark(start, from.y, LEFT, edge.critical)
    if (lane !== from.y) {
      horizontal(start, bend, from.y)
      vertical(bend, from.y, lane)
      horizontal(bend, turn, lane)
    } else horizontal(start, turn, from.y)
    if (lane !== to.y) vertical(turn, lane, to.y)
    horizontal(turn, end, to.y)
    mark(end, to.y, RIGHT, edge.critical)
  }
  const nodeAt = new Map<string, string>()
  for (const [id, at] of positions) nodeAt.set(`${at.x},${at.y}`, id)
  const targets = new Set(layout.edges.map((edge) => edge.to))
  const rows: GraphCell[][] = []
  for (let y = 0; y < height; y++) {
    const cells: GraphCell[] = []
    const push = (cell: GraphCell) => {
      const last = cells.at(-1)
      if (last && last.node === cell.node && last.critical === cell.critical && last.edge === cell.edge) last.text += cell.text
      else cells.push(cell)
    }
    for (let x = 0; x < width;) {
      const id = nodeAt.get(`${x},${y}`)
      if (id) {
        const text = label(id)
        push({ text: Array.from(text).slice(0, nodeWidth).join('').padEnd(nodeWidth), node: id, critical: layout.critical.includes(id), edge: false })
        x += nodeWidth
        continue
      }
      const value = bits[y]![x]!
      const next = nodeAt.get(`${x + 1},${y}`)
      const arrow = value && next && targets.has(next)
      push({ text: arrow ? '▶' : value ? (LINES[value] ?? '─') : ' ', critical: hot[y]![x]!, edge: Boolean(value) })
      x++
    }
    rows.push(cells)
  }
  return { rows, width, positions }
}
