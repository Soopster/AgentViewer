export type TimelineLayoutRow = {
  key: string
}

// Read-only key→index lookup. Kept minimal (only .get) so composed layouts
// can chain a small overlay in front of a large base map instead of cloning
// the base — see appendTimelineRowLayout.
export type TimelineRowIndex = Pick<Map<string, number>, 'get'>

export type TimelineRowLayout = {
  tops: Float64Array
  heights: Float64Array
  totalHeight: number
  indexByKey: TimelineRowIndex
}

export type TimelineScrollAnchor = {
  index: number
  key: string
  offset: number
}

export type TimelineMeasurementChange = {
  index: number
  previousHeight: number
  nextHeight: number
}

export type VirtualTimelineWindow = {
  startIndex: number
  endIndex: number
  totalHeight: number
}

export function indexTimelineRows(rows: readonly TimelineLayoutRow[]): TimelineRowIndex {
  const index = new Map<string, number>()
  for (let i = 0; i < rows.length; i++) index.set(rows[i]!.key, i)
  return index
}

export function buildTimelineRowLayout<Row extends TimelineLayoutRow>(
  timelineRows: readonly Row[],
  measuredHeights: ReadonlyMap<string, number>,
  estimateHeight: (row: Row) => number,
  indexByKey: TimelineRowIndex = indexTimelineRows(timelineRows),
): TimelineRowLayout {
  const n = timelineRows.length
  const tops = new Float64Array(n)
  const heights = new Float64Array(n)
  let totalHeight = 0

  for (let i = 0; i < n; i++) {
    const row = timelineRows[i]
    tops[i] = totalHeight
    heights[i] = measuredHeights.get(row.key) ?? estimateHeight(row)
    totalHeight += heights[i]
  }

  return { tops, heights, totalHeight, indexByKey }
}

// Compose a layout for [...baseRows, ...extraRows] by reusing a prebuilt
// `base` layout for the prefix and appending only `extraRows`. Equivalent to
// buildTimelineRowLayout over the concatenation, but it skips the per-row
// measured-height lookup + estimate for the (large, invariant) prefix — only
// a typed-array memcpy plus a tiny overlay map for the extras. The overlay is
// chained in front of the base index rather than cloning it: this runs on
// every live-streaming frame, and an O(prefix) Map clone per frame dominated
// the cost on multi-thousand-row transcripts. Row keys are unique across
// base and extras (live rows are 'live:'-prefixed), so lookup order between
// the two maps is immaterial.
//
// `base` must be a flat buildTimelineRowLayout product, not itself the result
// of appendTimelineRowLayout — chaining appends stacks overlay closures, so
// every index lookup pays O(chain depth).
export function appendTimelineRowLayout<Row extends TimelineLayoutRow>(
  base: TimelineRowLayout,
  extraRows: readonly Row[],
  measuredHeights: ReadonlyMap<string, number>,
  estimateHeight: (row: Row) => number,
): TimelineRowLayout {
  if (extraRows.length === 0) return base
  const baseN = base.tops.length
  const n = baseN + extraRows.length
  const tops = new Float64Array(n)
  const heights = new Float64Array(n)
  tops.set(base.tops)
  heights.set(base.heights)
  const extraIndexByKey = new Map<string, number>()
  let totalHeight = base.totalHeight

  for (let i = 0; i < extraRows.length; i++) {
    const row = extraRows[i]
    const idx = baseN + i
    tops[idx] = totalHeight
    heights[idx] = measuredHeights.get(row.key) ?? estimateHeight(row)
    extraIndexByKey.set(row.key, idx)
    totalHeight += heights[idx]
  }

  const baseIndexByKey = base.indexByKey
  const indexByKey: TimelineRowIndex = {
    get: (key) => extraIndexByKey.get(key) ?? baseIndexByKey.get(key),
  }

  return { tops, heights, totalHeight, indexByKey }
}

function upperBound(values: Float64Array, length: number, target: number): number {
  let low = 0
  let high = length

  while (low < high) {
    const mid = (low + high) >>> 1
    if (values[mid] <= target) low = mid + 1
    else high = mid
  }

  return low
}

export function findTimelineScrollAnchor<Row extends TimelineLayoutRow>(
  rows: readonly Row[],
  layout: TimelineRowLayout,
  scrollTop: number,
): TimelineScrollAnchor | null {
  const n = rows.length
  if (n === 0) return null

  let index = Math.max(0, upperBound(layout.tops, n, scrollTop) - 1)
  while (index < n - 1 && layout.tops[index] + layout.heights[index] <= scrollTop) {
    index += 1
  }

  const row = rows[index]
  if (!row) return null

  return {
    index,
    key: row.key,
    offset: scrollTop - layout.tops[index],
  }
}

/** The scroll position rows were laid out from. A page that got shorter has already moved the view up to its new end. */
export function scrollTopBeforeClamp(node: { scrollTop: number; scrollHeight: number; clientHeight: number }, last: number): number {
  return node.scrollTop >= node.scrollHeight - node.clientHeight - 1 ? Math.max(node.scrollTop, last) : node.scrollTop
}

/**
 * The place to keep in view after the rows themselves changed: a row above it may now be another height
 * without having been measured. That is the row at the top edge or, when `changed` says that one is
 * about to grow or shrink itself, the next. A row that gave way to others (the one that stands for parts of a
 * conversation put away) leaves the first of those at the edge. Null when nothing from there on is left.
 */
export function heldTimelineScrollAnchor<Row extends TimelineLayoutRow>(
  before: { rows: readonly Row[]; layout: TimelineRowLayout },
  after: TimelineRowLayout,
  { top, height }: { top: number; height: number },
  changed: (row: Row, index: number) => boolean,
  keyAt: (index: number) => string,
): TimelineScrollAnchor | null {
  const { rows, layout } = before
  const edge = findTimelineScrollAnchor(rows, layout, top)
  if (!edge) return null
  const at = (from: number) => {
    // A row can be merged into another; the next one down is still on the screen.
    for (let old = from; old < rows.length; old++) {
      const index = after.indexByKey.get(rows[old]!.key)
      if (index !== undefined) return { index, key: rows[old]!.key, offset: top - layout.tops[old]! }
    }
    return null
  }
  const held = at(edge.index)
  const above = edge.index > 0 ? after.indexByKey.get(rows[edge.index - 1]!.key) : undefined
  if (above !== undefined && held && held.key !== edge.key && held.index > above + 1) {
    return { index: above + 1, key: keyAt(above + 1), offset: 0 }
  }
  if (!held || edge.offset <= 0 || !changed(rows[edge.index]!, held.index)) return held
  const next = edge.index + 1
  return next < rows.length && layout.tops[next]! < top + height ? at(next) ?? held : held
}

export function computeTimelineScrollCompensation(
  changes: readonly TimelineMeasurementChange[],
  anchor: TimelineScrollAnchor | null,
): number {
  if (!anchor) return 0

  let scrollDelta = 0
  for (const change of changes) {
    if (change.index < anchor.index) {
      scrollDelta += change.nextHeight - change.previousHeight
    }
  }
  return scrollDelta
}

/**
 * How far to scroll when the row across the top edge is resized. Usually not at all: its top stays put.
 * `keepBelow` keeps what follows it instead, and a row that no longer reaches the edge is kept in view.
 */
export function edgeRowScrollShift(change: TimelineMeasurementChange, offset: number, viewportHeight: number, keepBelow: boolean): number {
  if (keepBelow) return change.nextHeight - change.previousHeight
  if (change.nextHeight > offset) return 0
  const bottom = Math.min(change.previousHeight - offset, viewportHeight)
  return change.nextHeight - bottom - offset
}

export function getVirtualTimelineWindow({
  layout,
  rowCount,
  scrollTop,
  viewportHeight,
  overscanPx,
}: {
  layout: TimelineRowLayout
  rowCount: number
  scrollTop: number
  viewportHeight: number
  overscanPx: number
}): VirtualTimelineWindow {
  // Past the end is the end: a view that follows it asks for Infinity.
  const top = Math.min(scrollTop, Math.max(0, layout.totalHeight - viewportHeight))
  const rangeStart = Math.max(0, top - overscanPx)
  const rangeEnd = top + viewportHeight + overscanPx

  let startIndex = Math.max(0, upperBound(layout.tops, rowCount, rangeStart) - 1)
  while (startIndex > 0 && layout.tops[startIndex - 1] + layout.heights[startIndex - 1] >= rangeStart) {
    startIndex -= 1
  }
  const endIndex = Math.max(upperBound(layout.tops, rowCount, rangeEnd), startIndex + 1)

  return {
    startIndex,
    endIndex: Math.min(endIndex, rowCount),
    totalHeight: layout.totalHeight,
  }
}

export function resolveTimelineRenderedHeight({
  measuredTotalHeight,
  activeScrollHeight,
  visibleBottom,
}: {
  measuredTotalHeight: number
  activeScrollHeight: number | null
  visibleBottom: number
}): number {
  if (activeScrollHeight == null) return measuredTotalHeight
  return Math.max(activeScrollHeight, visibleBottom)
}

// A prompt becomes sticky only once its top has crossed the viewport edge.
export function findStickyPromptIndex(indices: readonly number[], tops: Float64Array, edge: number) {
  let low = 0
  let high = indices.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (tops[indices[mid]] < edge) low = mid + 1
    else high = mid
  }
  return low === 0 ? null : indices[low - 1]
}
