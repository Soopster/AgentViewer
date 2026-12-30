/** @jsxImportSource @opentui/react */
import { subscribeTranscriptEvent } from './transcriptEvents'
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { CliRenderEvents, LayoutEvents, type BoxRenderable, type ScrollBoxRenderable } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { RowHeightIndex } from './rowHeightIndex'
import { useWindowVisible } from './windowActivity'
import { useStableEvent } from './useStableEvent'

export type RevealRow = (position: number, includePrevious: boolean, align?: 'start') => void
export type TranscriptBlockRestore = { id: string; offset: number }
export const TranscriptBlockRestoreContext = createContext<RefObject<TranscriptBlockRestore | null> | null>(null)
export const TranscriptViewportContext = createContext<RefObject<ScrollBoxRenderable | null> | null>(null)

/** Shares the window's scrolling surface. Spacers retain the complete content
 * extent, while only visible blocks/rows and overscan own native renderables.
 * Measurement keys include document geometry (e.g. width and diff layout).
 */
export function VirtualTranscriptRows<Row>({
  pushDownAt = -1,
  rows,
  rowKey,
  estimateHeight,
  geometryKey,
  renderRow,
  revealRef,
  jumpKey,
  documentKey = '',
  threshold = 160,
  overscanRows,
}: {
  /** Give spare viewport rows to the gap before this group, outside measured rows. */
  pushDownAt?: number
  rows: readonly Row[]
  rowKey: (row: Row, index: number) => string
  estimateHeight: (row: Row, index: number) => number
  geometryKey: string
  renderRow: (row: Row, index: number) => React.ReactNode
  documentKey?: string
  threshold?: number
  overscanRows?: number
  revealRef?: RefObject<RevealRow | null>
  jumpKey?: string
}) {
  const viewport = useContext(TranscriptViewportContext)
  const restoring = useContext(TranscriptBlockRestoreContext)
  const visible = useWindowVisible()
  const renderer = useRenderer()
  const root = useRef<BoxRenderable | null>(null)
  const nodes = useRef(new Map<number, BoxRenderable>())
  const measurements = useRef<{ key: string; heights: Map<string, number> }>({ key: geometryKey, heights: new Map() })
  const model = useMemo(() => {
    const old = measurements.current.key === geometryKey ? measurements.current.heights : new Map<string, number>()
    const retained = new Map<string, number>()
    const keys = rows.map(rowKey)
    const heights = rows.map((row, index) => {
      const measured = old.get(keys[index]!)
      if (measured !== undefined) retained.set(keys[index]!, measured)
      return measured ?? estimateHeight(row, index)
    })
    return { keys, index: new RowHeightIndex(heights), measurements: { key: geometryKey, heights: retained } }
  }, [rows, geometryKey])
  useLayoutEffect(() => {
    measurements.current = model.measurements
  }, [model])
  const virtual = Boolean(viewport && rows.length > threshold)
  const [range, setRange] = useState(() => model.index.window(0, viewport?.current?.viewport.height || 24, overscanRows))
  const currentRange = useRef(range)
  const idForKey = (key: string) => `virtual-row:${JSON.stringify([documentKey, key])}`
  const restoreLookup = useRef<{ id: string; model: typeof model; index: number } | null>(null)
  const syncing = useRef(false)
  const sync = useStableEvent(() => {
    const sb = viewport?.current
    const block = root.current
    // Before its first layout the viewport is 0 rows tall: syncing to that drops the rows just
    // mounted, to build them again a moment later. The layout event syncs once there is a height.
    if (!virtual || !visible || !sb || !block || sb.viewport.height <= 0) return
    let relativeTop = sb.scrollTop - (block.y - sb.content.y)
    const request = restoring?.current
    if (request && (restoreLookup.current?.id !== request.id || restoreLookup.current.model !== model)) {
      restoreLookup.current = { id: request.id, model, index: model.keys.findIndex((key) => idForKey(key) === request.id) }
    }
    if (request && (restoreLookup.current?.index ?? -1) >= 0) {
      relativeTop = model.index.offset(restoreLookup.current!.index) - request.offset
      const top = block.y - sb.content.y + relativeTop
      if (!syncing.current && Math.abs(sb.scrollTop - top) > 0.5) {
        syncing.current = true
        try {
          sb.scrollTo(top)
        } finally {
          syncing.current = false
        }
      }
    }
    // A block measured shorter than its estimate is laid out before the view follows it up. Until then the
    // view is past the end of the transcript, not below this block: dropping its rows there would bring
    // the estimate back, and the two would alternate for good.
    if (relativeTop > model.index.total) {
      const last = sb.content.getChildren().at(-1) as BoxRenderable | undefined
      if (last) relativeTop = Math.min(relativeTop, last.y + last.height - block.y - block.height + model.index.total - sb.viewport.height)
    }
    // A far-offscreen block needs one placeholder, not a window at either end.
    const next =
      relativeTop + sb.viewport.height < -sb.viewport.height || relativeTop > model.index.total + sb.viewport.height
        ? { start: 0, end: 0, before: 0, after: model.index.total }
        : model.index.window(relativeTop, sb.viewport.height, overscanRows)
    const previous = currentRange.current
    if (previous.start !== next.start || previous.end !== next.end || previous.before !== next.before || previous.after !== next.after) {
      currentRange.current = next
      setRange(next)
    }
  })
  useEffect(() => {
    if (!virtual || !visible) return
    const sb = viewport?.current
    const bar = sb?.verticalScrollBar
    const measure = () => {
      const block = root.current
      if (!sb || !block) return
      const relativeTop = sb.scrollTop - (block.y - sb.content.y)
      const anchor = model.index.at(Math.max(0, relativeTop))
      let correction = 0
      for (const [index, node] of nodes.current) {
        if (node.isDestroyed || node.height <= 0) continue
        const delta = model.index.update(index, node.height)
        measurements.current.heights.set(model.keys[index]!, node.height)
        if (index < anchor) correction += delta
      }
      // At the end the scrollbox has followed the change already.
      const atEnd = sb.scrollTop + sb.viewport.height >= sb.scrollHeight
      if (correction && relativeTop > 0 && !atEnd) sb.scrollTo(sb.scrollTop + correction)
      sync()
    }
    bar?.on('change', sync)
    // The layout event comes before the new sizes can be read: measured there, every height is the one of the
    // layout before, and the last layout is never measured at all.
    let changed = false
    const unsubscribeLayout = subscribeTranscriptEvent(renderer.root, LayoutEvents.LAYOUT_CHANGED, () => {
      changed = true
    })
    const unsubscribeFrame = subscribeTranscriptEvent(renderer, CliRenderEvents.FRAME, () => {
      if (!changed) return
      changed = false
      measure()
    })
    sync()
    return () => {
      bar?.off('change', sync)
      unsubscribeLayout()
      unsubscribeFrame()
    }
  }, [viewport, renderer, virtual, visible, model, sync])
  // A keyboard jump can target a row that has no native child yet.
  React.useImperativeHandle(
    revealRef,
    () => (position, includePrevious, align) => {
      const sb = viewport?.current
      const block = root.current
      if (!sb || !block || position < 0 || position >= rows.length) return
      const origin = block.y - sb.content.y
      const bottom = origin + model.index.offset(position + 1)
      const top = origin + model.index.offset(includePrevious ? Math.max(0, position - 1) : position)
      if (align === 'start' || top < sb.scrollTop) sb.scrollTo(top)
      else if (bottom > sb.scrollTop + sb.viewport.height) sb.scrollTo(bottom - sb.viewport.height)
      sync()
    },
    [model, viewport, rows.length, sync],
  )
  const lastJump = useRef(jumpKey)
  useEffect(() => {
    if (!virtual || !visible || !jumpKey || jumpKey === lastJump.current) return
    lastJump.current = jumpKey
    const position = model.keys.indexOf(jumpKey)
    const sb = viewport?.current
    const block = root.current
    if (position < 0 || !sb || !block) return
    const top = block.y - sb.content.y + model.index.offset(position)
    if (top < sb.scrollTop || top + model.index.height(position) > sb.scrollTop + sb.viewport.height) {
      sb.scrollTo(top)
      sync()
    }
  }, [jumpKey, virtual, visible, model, viewport, sync])
  if (!virtual)
    return (
      <>
        {rows.map((row, index) => (
          <React.Fragment key={model.keys[index]}>{renderRow(row, index)}</React.Fragment>
        ))}
      </>
    )
  // A new document must not reuse another document's stale range bounds.
  const start = Math.min(range.start, rows.length)
  const end = Math.max(start, Math.min(range.end, rows.length))
  return (
    <box ref={root} flexDirection="column" flexGrow={pushDownAt >= 0 ? 1 : 0}>
      {model.index.offset(start) > 0 ? <box height={model.index.offset(start)} flexShrink={0} /> : null}
      {rows.slice(start, end).map((row, relative) => {
        const index = start + relative
        const item = (
          <box
            key={model.keys[index]}
            id={idForKey(model.keys[index]!)}
            ref={(node) => {
              if (node) nodes.current.set(index, node)
              else nodes.current.delete(index)
            }}
            flexDirection="column"
            flexShrink={0}
          >
            {renderRow(row, index)}
          </box>
        )
        return index === pushDownAt ? (
          <React.Fragment key={model.keys[index]}>
            <box flexGrow={1} />
            {item}
          </React.Fragment>
        ) : (
          item
        )
      })}
      {model.index.total - model.index.offset(end) > 0 ? <box height={model.index.total - model.index.offset(end)} flexShrink={0} /> : null}
    </box>
  )
}
