import { RGBA, TextAttributes, type OptimizedBuffer } from '@opentui/core'
import type { TuiThemePalette } from '../../../tui/theme'

type Rgb = readonly [number, number, number]

/** What a scene draws on. Points are in braille dots (2 × 4 per cell); glyphs are in cells. */
export type Field = {
  readonly width: number
  readonly height: number
  /** Rows above the title, where a scene keeps its subject. */
  artHeight: number
  dot(x: number, y: number, accent: number, strength: number): void
  line(x0: number, y0: number, x1: number, y1: number, accent: number, from: number, to: number): void
  glyph(x: number, y: number, char: string, accent: number, strength: number): void
  glow(cx: number, cy: number, rx: number, ry: number, accent: number, strength: number): void
}

/** Accent slots: three theme hues and the foreground, for hot centres. */
export const CYAN = 0
export const VIOLET = 1
export const GREEN = 2
export const WHITE = 3

// Bit for each dot of a braille cell, indexed by (row * 2 + column).
const BRAILLE = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80]
const GLOW_CEILING = 0.2
// Colours move in steps, so a mark that barely changed costs the terminal nothing.
const INK_STEPS = 5
const GLOW_STEPS = 40

function rgb(hex: string): Rgb {
  const { r, g, b } = RGBA.fromHex(hex)
  return [r, g, b]
}

export class StartupField implements Field {
  artHeight: number
  readonly muted: RGBA
  readonly faint: RGBA
  private readonly bg: Rgb
  private readonly accents: readonly Rgb[]
  private readonly strength: Float32Array
  private readonly hue: Uint8Array
  private readonly glowStrength: Float32Array
  private readonly glowHue: Uint8Array
  private readonly cellBg: Float32Array
  private readonly marked: Uint8Array
  private glows: number[][] = []
  private paintedGlows = ''
  private readonly glyphs = new Map<number, { char: string; accent: number; strength: number }>()
  // setCell copies its colours, so two scratch values serve every cell.
  private readonly fgScratch = RGBA.fromInts(0, 0, 0)
  private readonly bgScratch = RGBA.fromInts(0, 0, 0)

  constructor(
    readonly width: number,
    readonly height: number,
    theme: TuiThemePalette,
  ) {
    this.artHeight = height
    this.bg = rgb(theme.bg)
    this.accents = [rgb(theme.cyan), rgb(theme.violet), rgb(theme.green), rgb(theme.text)]
    this.muted = RGBA.fromHex(theme.muted)
    this.faint = RGBA.fromHex(theme.dim)
    this.strength = new Float32Array(width * height * 8)
    this.hue = new Uint8Array(width * height * 8)
    this.glowStrength = new Float32Array(width * height)
    this.glowHue = new Uint8Array(width * height)
    this.cellBg = new Float32Array(width * height * 3)
    this.marked = new Uint8Array(width * height)
  }

  clear() {
    this.strength.fill(0)
    this.marked.fill(0)
    this.glows = []
    this.glyphs.clear()
  }

  dot(x: number, y: number, accent: number, strength: number) {
    const px = Math.round(x)
    const py = Math.round(y)
    if (px < 0 || py < 0 || px >= this.width * 2 || py >= this.height * 4 || strength <= 0) return
    const index = py * this.width * 2 + px
    if (strength > this.strength[index]!) {
      this.strength[index] = Math.min(1, strength)
      this.hue[index] = accent
      this.marked[(py >> 2) * this.width + (px >> 1)] = 1
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, accent: number, from: number, to: number) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let step = 0; step <= steps; step++) {
      const t = step / steps
      this.dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, accent, from + (to - from) * t)
    }
  }

  glyph(x: number, y: number, char: string, accent: number, strength: number) {
    const cx = Math.round(x)
    const cy = Math.round(y)
    if (cx < 0 || cy < 0 || cx >= this.width || cy >= this.height) return
    this.glyphs.set(cy * this.width + cx, { char, accent, strength })
  }

  glow(cx: number, cy: number, rx: number, ry: number, accent: number, strength: number) {
    this.glows.push([cx, cy, rx, ry, accent, strength])
  }

  private spread(cx: number, cy: number, rx: number, ry: number, accent: number, strength: number) {
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(this.height, cy + ry); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(this.width, cx + rx); x++) {
        const distance = Math.hypot((x - cx) / rx, (y - cy) / ry)
        if (distance >= 1) continue
        const value = (1 - distance) ** 2 * strength
        const index = y * this.width + x
        if (value > this.glowStrength[index]!) {
          this.glowStrength[index] = value
          this.glowHue[index] = accent
        }
      }
    }
  }

  private mix(target: RGBA, from: Rgb, fromOffset: ArrayLike<number> | null, offset: number, accent: number, amount: number) {
    const to = this.accents[accent]!
    const r = fromOffset ? fromOffset[offset]! : from[0]
    const g = fromOffset ? fromOffset[offset + 1]! : from[1]
    const b = fromOffset ? fromOffset[offset + 2]! : from[2]
    target.r = r + (to[0] - r) * amount
    target.g = g + (to[1] - g) * amount
    target.b = b + (to[2] - b) * amount
    return target
  }

  private background(x: number, y: number) {
    const offset = (y * this.width + x) * 3
    this.bgScratch.r = this.cellBg[offset]!
    this.bgScratch.g = this.cellBg[offset + 1]!
    this.bgScratch.b = this.cellBg[offset + 2]!
    return this.bgScratch
  }

  /** Empties a box of marks (the glow stays), so the lettering over it reads cleanly. */
  reserve(left: number, top: number, columns: number, rows: number) {
    for (let y = Math.max(0, top); y < Math.min(this.height, top + rows); y++) {
      for (let x = Math.max(0, left); x < Math.min(this.width, left + columns); x++) {
        this.glyphs.delete(y * this.width + x)
        for (let dot = 0; dot < 8; dot++) this.strength[(y * 4 + (dot >> 1)) * this.width * 2 + x * 2 + (dot & 1)] = 0
      }
    }
  }

  /** The backdrop changes only while a scene is arriving, so it is rebuilt only when its glows do. */
  private shadeBackdrop() {
    const key = this.glows.join(';')
    if (key === this.paintedGlows) return
    this.paintedGlows = key
    this.glowStrength.fill(0)
    this.glowHue.fill(0)
    for (const [cx, cy, rx, ry, accent, strength] of this.glows) this.spread(cx!, cy!, rx!, ry!, accent!, strength!)
    for (let cell = 0; cell < this.width * this.height; cell++) {
      const amount = Math.round(Math.min(GLOW_CEILING, this.glowStrength[cell]!) * GLOW_STEPS) / GLOW_STEPS
      const tint = this.mix(this.bgScratch, this.bg, null, 0, this.glowHue[cell]!, amount)
      this.cellBg[cell * 3] = tint.r
      this.cellBg[cell * 3 + 1] = tint.g
      this.cellBg[cell * 3 + 2] = tint.b
    }
  }

  flush(buffer: OptimizedBuffer) {
    this.shadeBackdrop()
    const dotsWide = this.width * 2
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = y * this.width + x
        const glyph = this.glyphs.get(cell)
        let char = ' '
        let accent = 0
        let peak = 0
        if (glyph) {
          ;({ char, accent, strength: peak } = glyph)
        } else if (this.marked[cell]) {
          let bits = 0
          for (let dot = 0; dot < 8; dot++) {
            const index = (y * 4 + (dot >> 1)) * dotsWide + x * 2 + (dot & 1)
            const value = this.strength[index]!
            if (value < 0.06) continue
            bits |= BRAILLE[dot]!
            if (value > peak) {
              peak = value
              accent = this.hue[index]!
            }
          }
          if (bits) char = String.fromCharCode(0x2800 + bits)
        }
        const ink = char === ' ' ? 0 : 0.18 + (Math.ceil(Math.min(1, peak) * INK_STEPS) / INK_STEPS) * 0.82
        const fg = this.mix(this.fgScratch, this.bg, this.cellBg, cell * 3, accent, ink)
        buffer.setCell(x, y, char, fg, this.background(x, y))
      }
    }
  }

  /** A foreground character over whatever the scene left behind it. */
  text(buffer: OptimizedBuffer, x: number, y: number, char: string, color: RGBA, attributes = TextAttributes.NONE) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    buffer.setCell(x, y, char, color, this.background(x, y), attributes)
  }

  paintAccent(buffer: OptimizedBuffer, x: number, y: number, char: string, from: number, to: number, blend: number, shine: number) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const a = this.accents[from]!
    const b = this.accents[to]!
    const light = this.accents[WHITE]!
    const channel = (index: 0 | 1 | 2) => {
      const base = a[index] + (b[index] - a[index]) * blend
      return base + (light[index] - base) * shine
    }
    this.fgScratch.r = channel(0)
    this.fgScratch.g = channel(1)
    this.fgScratch.b = channel(2)
    buffer.setCell(x, y, char, this.fgScratch, this.background(x, y), TextAttributes.BOLD)
  }

  progress(buffer: OptimizedBuffer, y: number, columns: number, phase: number, reveal: number) {
    const left = Math.floor((this.width - columns) / 2)
    const filled = Math.round(columns * (1 - (1 - reveal) ** 3))
    for (let x = 0; x < columns; x++) {
      const along = x / Math.max(1, columns - 1)
      if (x >= filled) {
        this.text(buffer, left + x, y, '─', this.faint)
        continue
      }
      const pulse = Math.max(0, 1 - Math.abs(along - (((phase * 3) % 1.4) - 0.2)) * 9)
      this.paintAccent(buffer, left + x, y, '━', CYAN, VIOLET, along, pulse)
    }
  }
}
