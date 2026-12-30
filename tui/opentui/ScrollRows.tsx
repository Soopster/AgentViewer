/** @jsxImportSource @opentui/react */
import { useReducer, useRef, useState, type ReactNode } from 'react'
import type { BoxRenderable } from '@opentui/core'
import type { TuiThemePalette } from '../theme'

const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max))

/**
 * A list of one-line rows that draws only those that fit. It keeps the chosen row in view when the
 * choice, the room or `follow` changes; the wheel moves the view and leaves the choice alone.
 * `room` is the height to assume until it has been measured.
 */
export function ScrollRows({
  id,
  count,
  index,
  room: assumed,
  follow = '',
  theme,
  height,
  renderRow,
}: {
  id: string
  count: number
  index: number
  room: number
  follow?: string
  theme: TuiThemePalette
  /** Rows to take; without it the list fills its parent. */
  height?: number
  /** Draws a row in `width` columns less than the list's own: 1 while there is a scroll bar, else 0. */
  renderRow: (index: number, taken: number) => ReactNode
}) {
  const [measured, setMeasured] = useState<number | null>(null)
  const [, redraw] = useReducer((value: number) => value + 1, 0)
  const box = useRef<BoxRenderable | null>(null)
  const room = Math.max(1, measured ?? height ?? assumed)
  const view = useRef({ top: 0, seen: '' })
  const seen = `${index}:${room}:${follow}`
  let top = view.current.top
  if (view.current.seen !== seen && (index < top || index >= top + room)) {
    // One step off the edge moves one row; a jump lands with rows on both sides.
    top = index === top - 1 ? index : index === top + room ? top + 1 : index - Math.floor(room / 2)
  }
  top = clamp(top, Math.max(0, count - room))
  view.current = { top, seen }
  const scrolls = count > room
  const thumb = Math.max(1, Math.round((room * room) / Math.max(1, count)))
  const thumbTop = scrolls ? Math.round((top / (count - room)) * (room - thumb)) : 0
  return (
    <box
      id={id}
      ref={box}
      flexDirection="row"
      overflow="hidden"
      minHeight={1}
      {...(height === undefined ? { flexGrow: 1, flexShrink: 1, flexBasis: 0 } : { height, flexShrink: 1 })}
      onSizeChange={() => {
        const next = box.current?.height
        if (next && next !== measured) setMeasured(next)
      }}
      onMouseScroll={(event) => {
        const direction = event.scroll?.direction
        if (!scrolls || (direction !== 'up' && direction !== 'down')) return
        event.stopPropagation()
        const next = clamp(top + (direction === 'up' ? -1 : 1) * Math.max(1, Math.round(event.scroll?.delta ?? 1)), count - room)
        if (next !== top) {
          view.current = { top: next, seen }
          redraw()
        }
      }}
    >
      <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="column" overflow="hidden">
        {Array.from({ length: Math.min(room, count - top) }, (_, offset) => renderRow(top + offset, scrolls ? 1 : 0))}
      </box>
      {scrolls ? (
        <box id={`${id}:bar`} width={1} flexShrink={0} flexDirection="column">
          {Array.from({ length: room }, (_, row) => {
            const on = row >= thumbTop && row < thumbTop + thumb
            return (
              <text key={row} fg={on ? theme.cyan : theme.border} wrapMode="none" selectable={false}>
                {on ? '┃' : '│'}
              </text>
            )
          })}
        </box>
      ) : null}
    </box>
  )
}
