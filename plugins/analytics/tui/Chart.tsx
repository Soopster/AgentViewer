/** @jsxImportSource @opentui/react */
import { cellPointer } from '../../../tui/opentui/shell/sdk'
import { useLayoutEffect, useRef } from 'react'
import { FrameBufferRenderable, parseColor, type MouseEvent } from '@opentui/core'
import { extend } from '@opentui/react'
import type { TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import { fmtNum } from '../../../lib/analytics'

declare module '@opentui/react' {
  interface OpenTUIComponents {
    analyticsPlot: typeof FrameBufferRenderable
  }
}
extend({ analyticsPlot: FrameBufferRenderable })

const levels = ' ▁▂▃▄▅▆▇█'
export function plotColumns(width: number) {
  return Math.max(1, width - (width >= 16 ? 8 : 0))
}

type Props = {
  id?: string
  values: number[]
  width: number
  height: number
  theme: TuiThemePalette
  colors: string[]
  format?: (n: number) => string
  cursor?: number
  onPick?: (index: number) => void
}

// Keep peaks when multiple messages share a column. For cumulative series this
// also preserves the final total. A zero sample never gets a painted bar.
export function Chart({ id, values, width, height, theme, colors, format = fmtNum, cursor, onPick }: Props) {
  const ref = useRef<FrameBufferRenderable>(null)
  const cols = plotColumns(width)
  const gutter = width - cols
  useLayoutEffect(() => {
    const plot = ref.current
    if (!plot || !values.length) return
    const buffer = plot.frameBuffer
    const bg = parseColor(theme.surface)
    const axis = parseColor(theme.dim)
    const highlight = parseColor(theme.surface3)
    const palette = colors.map((c) => parseColor(c))
    buffer.clear(bg)
    const samples = new Float64Array(cols)
    let peak = 0
    for (let x = 0; x < cols; x++) {
      const start = Math.floor((x * values.length) / cols)
      const end = Math.floor(((x + 1) * values.length) / cols)
      let value = values[start]!
      for (let i = start + 1; i < end; i++) value = Math.max(value, values[i]!)
      samples[x] = value
      peak = Math.max(peak, value)
    }
    const units = samples.map((value) => (peak > 0 && value > 0 ? Math.max(1, Math.round((value / peak) * height * 8)) : 0))
    const text = parseColor(theme.text)
    for (let y = 0; y < height; y++) {
      const base = (height - y - 1) * 8
      const guide = y === 0 || y === height - 1
      if (gutter && guide && (peak || y > 0)) {
        const label = y === 0 ? format(peak) : '0'
        if (label.length < gutter) buffer.drawText(label, gutter - 1 - label.length, y, axis, bg)
      }
      const color = palette[Math.floor((y * palette.length) / height)]!
      let row = ''
      for (const size of units) row += size > base ? levels[Math.min(8, size - base)]! : guide ? '·' : ' '
      buffer.drawText(row, gutter, y, color, bg)
      if (cursor !== undefined) {
        const x = Math.ceil((cursor * cols) / values.length)
        buffer.drawText(row[x] === ' ' || row[x] === '·' ? '│' : row[x]!, gutter + x, y, text, highlight)
      }
    }
    plot.requestRender()
  }, [values, cols, height, theme, colors, format, cursor, gutter])
  if (!values.length) return <text fg={theme.dim}>(no data)</text>
  const pick = (event: MouseEvent) => {
    if (!onPick || event.button !== 0) return
    const x = event.x - (event.currentTarget?.x ?? 0) - gutter
    if (x >= 0 && x < cols) onPick(Math.floor((x * values.length) / cols))
  }
  return (
    <analyticsPlot
      key={width + 'x' + height}
      id={id}
      ref={ref}
      width={Math.max(1, width)}
      height={height}
      flexShrink={0}
      onMouse={onPick ? cellPointer : undefined}
      onMouseDown={onPick ? pick : undefined}
      onMouseDrag={onPick ? pick : undefined}
    />
  )
}
