import type { TuiPierreDiffRow, TuiPierreSplitRow } from '../pierreDiffView'

export type DiffGeometryRow = { top: number; height: number }
/**
 * Where every row of a diff sits. A 100-file diff is thousands of rows, so a row costs one number here:
 * its keys are made when a reading position is saved or looked for, never kept.
 */
export type DiffGeometry = {
  length: number
  total: number
  row(index: number): DiffGeometryRow | undefined
  keys(index: number): string[]
  /** The first row with this key. */
  indexOf(key: string): number | undefined
}
export type DiffViewportAnchor = { keys: string[]; offset: number; fallbackTop: number }

/** Share source-line identities between unified and split rows. */
export function diffRowKeys(row: TuiPierreDiffRow | TuiPierreSplitRow): string[] {
  const split = row as TuiPierreSplitRow
  const unified = row as TuiPierreDiffRow
  const oldLine = split.left?.lineNum ?? unified.oldLine
  const newLine = split.right?.lineNum ?? unified.newLine
  if (row.contextGap) return [`gap:${row.contextGap.id}`]
  const prefix = row.filePath ? `${row.filePath}\0` : ''
  return [newLine == null ? null : `new:${newLine}`, oldLine == null ? null : `old:${oldLine}`]
    .filter((key): key is string => key !== null)
    .concat(oldLine == null && newLine == null ? [row.tone === 'file' ? 'file' : `${row.tone}:${row.text ?? ''}`] : [])
    .map((key) => prefix + key)
}

/** Include hidden headers and inline note heights in the same coordinate system. */
export function buildDiffGeometry(length: number, height: (index: number) => number, keys: (index: number) => string[] = () => []): DiffGeometry {
  const tops = new Uint32Array(length + 1)
  for (let index = 0; index < length; index++) tops[index + 1] = tops[index]! + height(index)
  return {
    length,
    total: tops[length]!,
    keys,
    row: (index) => (index >= 0 && index < length ? { top: tops[index]!, height: tops[index + 1]! - tops[index]! } : undefined),
    indexOf(key) {
      for (let index = 0; index < length; index++) if (keys(index).includes(key)) return index
      return undefined
    },
  }
}

/** Find the row covering a terminal offset without scanning the full diff. */
export function diffRowAt(geometry: DiffGeometry, top: number): number {
  let lo = 0
  let hi = geometry.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const row = geometry.row(mid)!
    if (row.top + row.height <= top) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Mount only viewport rows plus overscan, preserving the full scroll extent. A scroll commits its new window
 * before the next frame, so the overscan only has to cover that; each mounted row holds native buffers.
 */
export function diffRowWindow(geometry: DiffGeometry, top: number, height: number) {
  const overscan = Math.max(8, Math.ceil(height / 4))
  const start = diffRowAt(geometry, Math.max(0, top - overscan))
  const end = Math.min(geometry.length, diffRowAt(geometry, top + height + overscan) + 1)
  const before = geometry.row(start)?.top ?? geometry.total
  const last = geometry.row(end - 1)
  return { start, end, before, after: Math.max(0, geometry.total - (last ? last.top + last.height : before)) }
}

export function captureDiffAnchor(geometry: DiffGeometry, top: number, preferredKey?: string): DiffViewportAnchor {
  const index = diffRowAt(geometry, top)
  const row = geometry.row(index)
  const keys = row ? geometry.keys(index) : []
  const ordered = preferredKey && keys.includes(preferredKey) ? [preferredKey, ...keys.filter((key) => key !== preferredKey)] : keys
  return { keys: ordered, offset: row ? top - row.top : 0, fallbackTop: top }
}

export function resolveDiffAnchor(geometry: DiffGeometry, anchor: DiffViewportAnchor): number {
  for (const key of anchor.keys) {
    const index = geometry.indexOf(key)
    if (index == null) continue
    const row = geometry.row(index)!
    return row.top + Math.min(anchor.offset, Math.max(0, row.height - 1))
  }
  return Math.min(anchor.fallbackTop, Math.max(0, geometry.total - 1))
}

/** Rows of context kept around the cursor while stepping, like Vim's `scrolloff`. */
export const DIFF_SCROLL_OFF = 5

/** Where the viewport must sit for a row to be visible with a margin around it.
 *
 *  Runs on every step key, so it moves the minimum distance and stays put while
 *  the row already has its margin. A margin that would leave the row no room is
 *  clamped to half the viewport, so it can never make the target unreachable. */
export function revealDiffScrollTop(rowTop: number, rowHeight: number, scrollTop: number, viewportHeight: number, scrollOff = DIFF_SCROLL_OFF): number {
  const height = Math.max(1, rowHeight)
  const viewport = Math.max(0, viewportHeight)
  // A wrapped row taller than the viewport cannot fit: show where it starts.
  if (height >= viewport) return Math.max(0, rowTop)
  const margin = Math.max(0, Math.min(scrollOff, Math.floor((viewport - height) / 2)))
  if (rowTop - margin < scrollTop) return Math.max(0, rowTop - margin)
  if (rowTop + height + margin > scrollTop + viewport) return Math.max(0, rowTop + height + margin - viewport)
  return scrollTop
}
