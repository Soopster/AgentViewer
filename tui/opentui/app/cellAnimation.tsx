/** @jsxImportSource @opentui/react */
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useRenderer } from '@opentui/react'
import { parseColor, type BoxRenderable, type CliRenderer, type OptimizedBuffer, type Renderable, type RGBA } from '@opentui/core'
import { animationBeatCount, subscribeAnimationBeat } from './animationClock'

// OpenTUI has no partial repaint: changing one glyph draws the whole scene and diffs it. A marker
// that turns or changes colour is a few cells, so a step writes those straight to the terminal and
// no frame is drawn. The renderer still sends only what differs from its record of the screen, and that
// record does not have the step in it: a cell going back to what was last painted would be skipped, and
// the terminal left on the step's glyph. So a step also spoils the record of its cells, which makes the
// next real frame write them whatever they hold.

export type ScreenCell = { x: number; y: number; glyph: string; fg: RGBA }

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
  for (const [[r, g, b, a], base] of [[fg, 38], [bg, 48]] as const) {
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
    const output = renderer.currentRenderBuffer.withBuffers(({ width, fg, bg, attributes }) => {
      let bytes = ''
      let last: { x: number; y: number; style: string } | undefined
      for (const { x, y, glyph, fg: color } of visible) {
        const cell = y * width + x
        const style = cellStyle(color.buffer, bg.subarray(cell * 4, cell * 4 + 4), attributes[cell]!)
        if (style === null) return null
        if (last?.y !== y || last?.x !== x - 1) bytes += `\x1b[${y + 1};${x + 1}H`
        bytes += last?.style === style ? glyph : style + glyph
        last = { x, y, style }
      }
      for (const { x, y } of visible) fg[(y * width + x) * 4 + 3] = SPOILED_ALPHA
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

/** One look of an animated run. Every frame of a run has the same length, one cell a character. */
export type CellFrame = { text: string; fg: string }

/** The frames of a glyph that turns without changing colour. */
export const glyphFrames = (glyphs: readonly string[], fg: string): CellFrame[] => glyphs.map((text) => ({ text, fg }))

/**
 * A short run of cells that changes on its own. Lay it over a `<text>` that starts with a frame's
 * text, inside `CellHost`: text takes no paint hook of its own. Neither React nor the scene hears
 * about a step. `width` cuts a run the text under it cuts.
 */
export function AnimatedCells({ frames, periodMs, active, width = Infinity, selectable = false }: {
  frames: readonly CellFrame[]
  periodMs: number
  active: boolean
  width?: number
  /** The text under it can be selected, so a selection may start here too. */
  selectable?: boolean
}) {
  const renderer = useRenderer()
  const look = frames.map((frame) => `${frame.fg}${frame.text}`).join('|')
  const runs = useMemo(() => frames.map(({ text, fg }) => ({ text: [...text].slice(0, width), fg: parseColor(fg) })), [look, width])
  const latest = useRef(runs)
  latest.current = runs
  // The clock's own count, so markers of a kind move together and a remounted one carries on.
  const beat = useRef(animationBeatCount(periodMs))
  const painted = useRef<{ owner: number; x: number; y: number } | null>(null)
  const current = () => latest.current[beat.current % latest.current.length]!
  useEffect(() => {
    if (!active) return
    return subscribeAnimationBeat(periodMs, () => {
      beat.current = animationBeatCount(periodMs)
      const last = painted.current
      if (!last) return
      const { text, fg } = current()
      const cells = text.map((glyph, index) => ({ x: last.x + index, y: last.y, glyph, fg }))
      if (stepCells(renderer, last.owner, cells) === 'unsupported') renderer.requestRender()
    })
  }, [active, periodMs, renderer])
  const paint = useCallback(function (this: Renderable, buffer: OptimizedBuffer) {
    const { text, fg } = current()
    painted.current = { owner: this.num, x: this.screenX, y: this.screenY }
    buffer.drawText(text.join(''), this.screenX, this.screenY, fg)
  }, [])
  const attach = useCallback((node: BoxRenderable | null) => {
    if (!node || !selectable) return
    node.selectable = true
    node.shouldStartSelection = () => true
  }, [selectable])
  return <box ref={attach} position="absolute" left={0} top={0} width={runs[0]!.text.length} height={1} renderAfter={paint} />
}

/** Text whose first cells are an `AnimatedCells`. */
export function CellHost({ id, children }: { id?: string; children: ReactNode }) {
  return <box id={id} flexDirection="column">{children}</box>
}
