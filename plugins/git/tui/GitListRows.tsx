/** @jsxImportSource @opentui/react */
import React, { useEffect, useState, type RefObject } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'

// All entries occupy one terminal row. Keep a viewport on either side so
// wheel input can advance without rebuilding the parent diff or workspace.
export function GitListRows<T>({ rows, height, scrollRef, children }: {
  rows: readonly T[]
  height: number
  scrollRef: RefObject<ScrollBoxRenderable | null>
  children: (row: T, index: number) => React.ReactNode
}) {
  const [top, setTop] = useState(0)
  const page = Math.max(1, height)
  const stride = Math.max(1, Math.floor(page / 2))
  const windowed = rows.length > page * 3
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll || !windowed) return
    const bar = scroll.verticalScrollBar
    const changed = ({ position }: { position: number }) => setTop(Math.floor(position / stride) * stride)
    changed({ position: scroll.scrollTop })
    bar.on('change', changed)
    return () => { bar.off('change', changed) }
  }, [scrollRef, windowed, rows.length, stride])
  if (!windowed) return <>{rows.map(children)}</>
  const start = Math.max(0, Math.min(top - page, rows.length - 3 * page))
  const end = start + 3 * page
  return <>
    <box height={start} flexShrink={0} />
    {rows.slice(start, end).map((row, index) => children(row, start + index))}
    <box height={rows.length - end} flexShrink={0} />
  </>
}
