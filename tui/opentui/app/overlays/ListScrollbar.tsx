/** @jsxImportSource @opentui/react */
// A scrollbar for a windowed list (the palette and the ⌃B/⌃K help): those
// render only the rows on show, so OpenTUI's scrollbox bar has nothing to
// measure. One column, a cell per visible row; a press on the track jumps there.
import { useRef } from 'react'
import type { BoxRenderable, MouseEvent } from '@opentui/core'
import type { TuiThemePalette } from '../../../theme'

/** Which cells of a `rows`-tall track the thumb covers. */
export function scrollbarThumb(total: number, rows: number, start: number): { from: number; to: number } | null {
  if (rows <= 0 || total <= rows) return null
  const size = Math.max(1, Math.round((rows * rows) / total))
  const maxStart = total - rows
  const from = Math.round((start / maxStart) * (rows - size))
  return { from, to: from + size }
}

export function ListScrollbar({ id, total, rows, start, theme, onJump, draggable = false }: {
  id: string
  total: number
  rows: number
  start: number
  theme: TuiThemePalette
  /** Called with the start row a press on the track asks for. */
  onJump: (start: number) => void
  draggable?: boolean
}) {
  const track = useRef<BoxRenderable | null>(null)
  const grab = useRef<number | null>(null)
  const thumb = scrollbarThumb(total, rows, start)
  if (!thumb) return null
  const maxStart = total - rows
  const thumbSize = thumb.to - thumb.from
  const seek = (event: MouseEvent, offset: number) => {
    event.stopPropagation()
    const cell = event.y - (track.current?.y ?? 0) - offset
    onJump(Math.round(Math.max(0, Math.min(1, cell / Math.max(1, rows - thumbSize))) * maxStart))
  }
  return (
    <box ref={track} id={id} width={1} height={rows} flexShrink={0} flexDirection="column"
      onMouseDown={draggable ? (event) => {
        if (event.button !== 0) return
        const cell = event.y - (track.current?.y ?? 0)
        if (cell >= thumb.from && cell < thumb.to) {
          event.stopPropagation()
          grab.current = cell - thumb.from
        } else {
          grab.current = Math.floor(thumbSize / 2)
          seek(event, grab.current)
        }
      } : undefined}
      onMouseDrag={draggable ? (event) => { if (grab.current !== null) seek(event, grab.current) } : undefined}
      onMouseUp={draggable ? () => { grab.current = null } : undefined}>
      {Array.from({ length: rows }, (_, cell) => {
        const inThumb = cell >= thumb.from && cell < thumb.to
        return (
          <box key={cell} height={1} width={1}
            onMouseDown={draggable ? undefined : (event: { button?: number; stopPropagation?: () => void }) => {
              event.stopPropagation?.()
              if ((event.button ?? 0) === 0) onJump(Math.round((cell / Math.max(rows - 1, 1)) * maxStart))
            }}>
            <text fg={inThumb ? draggable ? theme.cyan : theme.muted : theme.border} wrapMode="none" selectable={false}>{inThumb ? '█' : '│'}</text>
          </box>
        )
      })}
    </box>
  )
}
