import { RGBA, type CliRenderer, type OptimizedBuffer, type TabSelectRenderable } from '@opentui/core'
import { ANIMATION_STEP_MS, subscribeAnimationBeat } from './animationClock'
import { stepCells } from './cellAnimation'

/**
 * What a running tab's name starts with. The name stays still, because a new name per step would be
 * a new frame per step; only this cell turns. It is ASCII so it can be recognised in a painted
 * buffer, which holds other characters as pool ids.
 */
export const TAB_SPINNER_MARK = '*'

const passes = new WeakMap<TabSelectRenderable, (buffer: OptimizedBuffer) => void>()

/** Runs last in the strip's painter, which redraws names over whatever was there. */
export function paintTabSpinner(tabs: TabSelectRenderable | null, buffer: OptimizedBuffer): void {
  if (tabs?.visible) passes.get(tabs)?.(buffer)
}

/** Turns the mark on every tab whose value `running` holds. */
export function startTabSpinner(renderer: CliRenderer, tabs: TabSelectRenderable, running: ReadonlySet<unknown>, frames: readonly string[]): () => void {
  let index = 0
  let cells: Array<{ x: number; fg: RGBA; attributes: number }> = []
  const glyph = () => frames[index % frames.length]!
  const pass = (buffer: OptimizedBuffer) => {
    const offset = (tabs as unknown as { scrollOffset?: number }).scrollOffset ?? 0
    const slots = tabs.options.flatMap((option, tab) => (running.has(option.value) && tab >= offset ? [tabs.x + (tab - offset) * tabs.getTabWidth() + 1] : []))
    const painted = buffer.withBuffers(({ width, height, char, fg, bg, attributes }) =>
      slots.flatMap((x) => {
        const cell = tabs.y * width + x
        // Anything else there has been drawn over the strip.
        if (x < 0 || x >= Math.min(tabs.x + tabs.width, width) || tabs.y < 0 || tabs.y >= height || char[cell] !== TAB_SPINNER_MARK.codePointAt(0)) return []
        const color = (channels: Uint16Array) => RGBA.fromArray(channels.slice(cell * 4, cell * 4 + 4))
        return [{ x, fg: color(fg), bg: color(bg), attributes: attributes[cell]! }]
      }),
    )
    for (const cell of painted) buffer.drawText(glyph(), cell.x, tabs.y, cell.fg, cell.bg, cell.attributes)
    cells = painted
  }
  passes.set(tabs, pass)
  const stop = subscribeAnimationBeat(ANIMATION_STEP_MS, () => {
    index += 1
    if (
      cells.length &&
      stepCells(
        renderer,
        tabs.num,
        cells.map(({ x, fg, attributes }) => ({ x, y: tabs.y, glyph: glyph(), columns: 1, fg, attributes })),
      ) === 'unsupported'
    )
      renderer.requestRender()
  })
  return () => {
    stop()
    if (passes.get(tabs) === pass) passes.delete(tabs)
  }
}
