/** @jsxImportSource @opentui/react */
import { useCallback, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { useRenderer } from '@opentui/react'
import { parseColor, TextAttributes, type BoxRenderable, type CliRenderer, type OptimizedBuffer, type Renderable, type RGBA } from '@opentui/core'
import { animationBeatCount, subscribeAnimationBeat } from './animationClock'

// OpenTUI has no partial repaint: changing one glyph draws the whole scene and diffs it. A marker
// that turns or changes colour is a few cells, so a step writes those straight to the terminal and
// no frame is drawn. The renderer still sends only what differs from its record of the screen, and that
// record does not have the step in it: a cell going back to what was last painted would be skipped, and
// the terminal left on the step's glyph. So a step also spoils the record of its cells, which makes the
// next real frame write them whatever they hold.

/** `columns` is 2 for a wide glyph. */
export type ScreenCell = { x: number; y: number; glyph: string; columns: number; fg: RGBA; attributes: number }

/** `held`: nothing of it shows, or the screen is busy. `unsupported`: only a frame can draw it here. */
export type CellStep = 'stepped' | 'held' | 'unsupported'

/** The parts of the renderer this needs that OpenTUI does not type as public. Checked before use. */
type RendererInternals = { rendering?: boolean; nativeSession?: { write?(bytes: Uint8Array): boolean } }

const encoder = new TextEncoder()
/** An alpha nothing is painted with, so a cell recorded with it never matches what a frame draws. */
const SPOILED_ALPHA = 1
const STYLE_CODES = [1, 2, 3, 4] // Bold, dim, italic, underline: the low attribute bits, in order.

/** The SGR for a cell's colours, or null when they are not plain RGB. */
function cellStyle(fg: Uint16Array, bg: Uint16Array, attributes: number): string | null {
  if (attributes >>> STYLE_CODES.length) return null
  const codes = [0, ...STYLE_CODES.filter((_, bit) => attributes & (1 << bit))]
  for (const [[r, g, b, a], base] of [
    [fg, 38],
    [bg, 48],
  ] as const) {
    if (a === 0) codes.push(base + 1)
    else if (a === 255 && Math.max(r!, g!, b!) <= 255) codes.push(base, 2, r!, g!, b!)
    else return null
  }
  return `\x1b[${codes.join(';')}m`
}

/**
 * Shows the given cells without drawing a frame. `owner` is the renderable they belong to: a cell
 * something else is on top of, or that is scrolled out of view, is left alone. Each keeps the
 * background it was painted on.
 */
export function stepCells(renderer: CliRenderer, owner: number, cells: readonly ScreenCell[]): CellStep {
  const internals = renderer as unknown as RendererInternals
  if (renderer.isDestroyed || renderer.controlState === 'explicit_suspended' || internals.rendering) return 'held'
  const session = internals.nativeSession
  // The hit test is what says a cell is covered, and it needs the mouse on.
  if (!renderer.capabilities?.rgb || !renderer.useMouse || typeof session?.write !== 'function') return 'unsupported'
  try {
    const visible = cells.filter(({ x, y }) => renderer.hitTest(x, y) === owner)
    if (!visible.length) return 'held'
    const output = renderer.currentRenderBuffer.withBuffers(({ width, fg, bg }) => {
      let bytes = ''
      let last: { end: number; y: number; style: string } | undefined
      for (const { x, y, glyph, columns, fg: color, attributes } of visible) {
        const cell = y * width + x
        const style = cellStyle(color.buffer, bg.subarray(cell * 4, cell * 4 + 4), attributes)
        if (style === null) return null
        if (last?.y !== y || last?.end !== x) bytes += `\x1b[${y + 1};${x + 1}H`
        bytes += last?.style === style ? glyph : style + glyph
        last = { end: x + columns, y, style }
      }
      for (const { x, y, columns } of visible) {
        for (let cell = y * width + x; cell < y * width + x + columns; cell++) fg[cell * 4 + 3] = SPOILED_ALPHA
      }
      return bytes
    })
    if (output === null) return 'unsupported'
    // The cursor and its style are the renderer's: save them, and put them back.
    return output && session.write(encoder.encode(`\x1b7${output}\x1b8`)) ? 'stepped' : 'held'
  } catch {
    // The screen is being presented. The next beat tries again.
    return 'held'
  }
}

export type CellSpan = { text: string; fg: string; bold?: boolean }

const graphemes = new Intl.Segmenter()
const runtime = globalThis as unknown as { Bun: { stringWidth(text: string): number } }
const PLAIN = /^[\x20-\x7e]*$/

/** The spans as cells, cut or padded to exactly `width`, so a look always covers the one before it. */
function layoutSpans(spans: readonly CellSpan[], width: number): Array<Omit<ScreenCell, 'x' | 'y'> & { offset: number }> {
  const cells: Array<Omit<ScreenCell, 'x' | 'y'> & { offset: number }> = []
  let offset = 0
  let fg = parseColor('#000000')
  for (const span of spans) {
    fg = parseColor(span.fg)
    const plain = PLAIN.test(span.text)
    for (const glyph of plain ? span.text : Array.from(graphemes.segment(span.text), ({ segment }) => segment)) {
      const columns = plain ? 1 : runtime.Bun.stringWidth(glyph)
      if (columns < 1) continue
      if (offset + columns > width) break
      cells.push({ offset, glyph, columns, fg, attributes: span.bold ? TextAttributes.BOLD : 0 })
      offset += columns
    }
  }
  for (; offset < width; offset++) cells.push({ offset, glyph: ' ', columns: 1, fg, attributes: 0 })
  return cells
}

/** What `read` gives, looked at again every beat: the component re-renders only when it is a different value. */
export function useBeatValue<T extends string | number | boolean>(periodMs: number, active: boolean, read: () => T): T {
  const subscribe = useCallback((listener: () => void) => (active ? subscribeAnimationBeat(periodMs, listener) : () => {}), [periodMs, active])
  return useSyncExternalStore(subscribe, read, read)
}

/**
 * A run of cells that changes on its own. Lay it over a `<text>` showing the same thing, inside a box
 * they share: text takes no paint hook of its own. `read` is asked for the current look on every beat
 * and by every real frame. Neither React nor the scene hears about a step.
 */
export function LiveCells({
  read,
  periodMs,
  active,
  width,
  left = 0,
  onBeat,
  selectable = false,
}: {
  read: () => readonly CellSpan[]
  periodMs: number
  active: boolean
  width: number
  left?: number
  /** Called before the look is read on a beat, for a look that depends on how many there were. */
  onBeat?: () => void
  /** The text under it can be selected, so a selection may start here too. */
  selectable?: boolean
}) {
  const renderer = useRenderer()
  const latest = useRef({ read, width, onBeat })
  latest.current = { read, width, onBeat }
  const painted = useRef<{ owner: number; x: number; y: number } | null>(null)
  const look = () => layoutSpans(latest.current.read(), latest.current.width)
  useEffect(() => {
    if (!active) return
    return subscribeAnimationBeat(periodMs, () => {
      latest.current.onBeat?.()
      const last = painted.current
      if (!last) return
      const cells = look().map(({ offset, ...cell }) => ({ ...cell, x: last.x + offset, y: last.y }))
      if (stepCells(renderer, last.owner, cells) === 'unsupported') renderer.requestRender()
    })
  }, [active, periodMs, renderer])
  const paint = useCallback(function (this: Renderable, buffer: OptimizedBuffer) {
    painted.current = { owner: this.num, x: this.screenX, y: this.screenY }
    let run: { x: number; text: string; fg: RGBA; attributes: number } | undefined
    const draw = () => {
      if (run) buffer.drawText(run.text, run.x, this.screenY, run.fg, undefined, run.attributes)
    }
    for (const { offset, glyph, fg, attributes } of look()) {
      if (run && run.fg === fg && run.attributes === attributes) run.text += glyph
      else {
        draw()
        run = { x: this.screenX + offset, text: glyph, fg, attributes }
      }
    }
    draw()
  }, [])
  const attach = useCallback(
    (node: BoxRenderable | null) => {
      if (!node || !selectable) return
      node.selectable = true
      node.shouldStartSelection = () => true
    },
    [selectable],
  )
  return width < 1 ? null : <box ref={attach} position="absolute" left={left} top={0} width={width} height={1} renderAfter={paint} />
}

/** One look of an animated run. Every frame of a run takes the same number of cells. */
export type CellFrame = { text: string; fg: string }

/** The frames of a glyph that turns without changing colour. */
export const glyphFrames = (glyphs: readonly string[], fg: string): CellFrame[] => glyphs.map((text) => ({ text, fg }))

/** `LiveCells` that steps through `frames`, over a `<text>` that starts with the first. `width` cuts a run the text under it cuts. */
export function AnimatedCells({
  frames,
  periodMs,
  width = Infinity,
  ...rest
}: {
  frames: readonly CellFrame[]
  periodMs: number
  active: boolean
  width?: number
  left?: number
  selectable?: boolean
}) {
  // The clock's own count, so markers of a kind move together and a remounted one carries on.
  const read = () => [frames[animationBeatCount(periodMs) % frames.length]!]
  return <LiveCells read={read} periodMs={periodMs} width={Math.min(width, [...frames[0]!.text].length)} {...rest} />
}

/**
 * A clock's `LiveCells`, over the `text` it was drawn as. A time that takes more or fewer cells moves
 * what is after it, so it waits for its owner to lay it out again (`useBeatValue` on its length).
 */
export function ClockCells({
  text,
  read,
  fg,
  bold,
  active,
  left = 0,
  width = Infinity,
  selectable,
}: {
  text: string
  read: () => string
  fg: string
  bold?: boolean
  active: boolean
  left?: number
  width?: number
  selectable?: boolean
}) {
  const shown = useRef(text)
  if (shown.current.length !== text.length) shown.current = text
  const look = () => {
    const next = active ? read() : shown.current
    if (next.length === text.length) shown.current = next
    return [{ text: shown.current, fg, bold }]
  }
  return <LiveCells read={look} periodMs={1000} active={active} left={left} width={Math.min(text.length, width - left)} selectable={selectable} />
}

/** The box a text and the cells moving over it share. */
export function CellHost({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <box id={id} flexDirection="column">
      {children}
    </box>
  )
}
