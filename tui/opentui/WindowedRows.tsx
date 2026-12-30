/** @jsxImportSource @opentui/react */
import { useRenderer } from '@opentui/react'
import React, { useEffect, useMemo, useState, type RefObject } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'

/**
 * A list inside a scrollbox whose rows have known heights, for lists that can be long: files, sessions, notes, diff
 * lines. It mounts the viewport and a margin above and below, moved a margin at a time, so wheel input advances without
 * rebuilding the parent. Each mounted row holds native buffers (about 12 KB), so mapping 1,000 of them costs 12 MB.
 *
 * Put it first in the scrollbox; what follows it may be anything. `children` draws exactly `rowHeight` cells.
 */
export function WindowedRows<T>({
  rows,
  rowHeight = 1,
  height,
  scrollRef,
  reveal,
  children,
}: {
  rows: readonly T[]
  rowHeight?: number | ((row: T, index: number) => number)
  /** Rows the scrollbox shows. Without it, the terminal's: no viewport is taller. */
  height?: number
  scrollRef: RefObject<ScrollBoxRenderable | null>
  /** Keep this row in view as it changes. A ref on the row itself fails once the row is outside the window. */
  reveal?: number
  children: (row: T, index: number) => React.ReactNode
}) {
  const [top, setTop] = useState(0)
  const renderer = useRenderer()
  const page = Math.max(2, height ?? renderer.height)
  // A scroll commits its new window before the next frame, so the margin only has to cover that.
  const margin = Math.max(8, Math.ceil(page / 8))
  const tops = useMemo(() => {
    const result = new Uint32Array(rows.length + 1)
    for (let index = 0; index < rows.length; index++)
      result[index + 1] = result[index]! + (typeof rowHeight === 'number' ? rowHeight : rowHeight(rows[index]!, index))
    return result
  }, [rows, rowHeight])
  const total = tops[rows.length]!
  const windowed = total > page + 4 * margin
  // Not a layout effect: those run before the scrollbox around this has its ref.
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll || !windowed) return
    const bar = scroll.verticalScrollBar
    const changed = ({ position }: { position: number }) => setTop(Math.floor(position / margin) * margin)
    changed({ position: scroll.scrollTop })
    bar.on('change', changed)
    return () => {
      bar.off('change', changed)
    }
  }, [scrollRef, windowed, rows.length, margin])
  useEffect(() => {
    if (reveal === undefined || reveal < 0 || reveal >= rows.length) return
    // The scrollbox knows its size only once this content has been laid out.
    const timer = setTimeout(() => {
      const scroll = scrollRef.current
      if (!scroll) return
      const from = tops[reveal]!,
        to = tops[reveal + 1]!,
        shown = scroll.viewport.height
      if (from < scroll.scrollTop) scroll.scrollTo(from)
      else if (to > scroll.scrollTop + shown) scroll.scrollTo(Math.max(0, to - shown))
    }, 0)
    return () => clearTimeout(timer)
    // Only a new selection moves the list: a person who scrolled away from it stays there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal, scrollRef])
  if (!windowed) return <>{rows.map(children)}</>
  const mounted = page + 3 * margin
  const from = Math.max(0, Math.min(top - margin, total - mounted))
  const start = rowAt(tops, from),
    end = Math.min(rows.length, rowAt(tops, from + mounted) + 1)
  return (
    <>
      <box height={tops[start]!} flexShrink={0} />
      {rows.slice(start, end).map((row, index) => children(row, start + index))}
      <box height={total - tops[end]!} flexShrink={0} />
    </>
  )
}

/** The row covering a line. */
function rowAt(tops: Uint32Array, line: number): number {
  let low = 0,
    high = tops.length - 2
  while (low < high) {
    const middle = (low + high + 1) >>> 1
    if (tops[middle]! <= line) low = middle
    else high = middle - 1
  }
  return low
}
