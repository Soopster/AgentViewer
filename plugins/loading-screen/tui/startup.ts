import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { BoxRenderable, createTimeline, FrameBufferRenderable, getTimelineEngine, RGBA, TextAttributes, type CliRenderer } from '@opentui/core'
import type { TuiThemePalette } from '../../../tui/theme'

const PERIOD = 1600
const TAU = Math.PI * 2
const FRAMES_PER_SECOND = 24
const WIDTH = 64
const HEIGHT = 17
type Variation = keyof typeof drawVariation

function chooseVariation(): Variation {
  const directory = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'agent-viewer')
  const file = join(directory, 'loading-screen-last')
  let previous: string | undefined
  try { previous = readFileSync(file, 'utf8').trim() } catch { /* First launch. */ }
  const candidates = VARIATIONS.filter((variation) => variation !== previous)
  const selected = candidates[Math.floor(Math.random() * candidates.length)]!
  const temporary = `${file}.${process.pid}.tmp`
  try {
    mkdirSync(directory, { recursive: true })
    writeFileSync(temporary, selected)
    renameSync(temporary, file)
  } catch {
    // A read-only configuration directory still gets a randomly chosen screen.
    try { rmSync(temporary, { force: true }) } catch { /* Best effort. */ }
  }
  return selected
}

type Dot = (x: number, y: number, char: string, color: RGBA) => void
type Field = { width: number; height: number; phase: number; dot: Dot; dim: RGBA; accents: readonly RGBA[] }

function orbits({ width, height, phase, dot, dim, accents }: Field) {
  for (const direction of [-1, 1]) {
    const accent = accents[direction < 0 ? 0 : 1]!
    const offset = direction < 0 ? 0.38 : 0
    const paint = (angle: number, char: string, color: RGBA) => {
      const x = Math.cos(angle)
      const y = Math.sin(angle) * 0.59 + x * direction * 0.34
      dot(width / 2 + x * width * 0.39, height / 2 + y * height * 0.5, char, color)
    }
    for (let point = 0; point < 70; point++) paint(point / 70 * TAU, '·', dim)
    for (let tail = 14; tail >= 0; tail--) {
      const angle = direction * ((phase + offset) * TAU - tail * 0.081)
      paint(angle, tail === 0 ? '●' : tail < 6 ? '•' : '·', tail < 10 ? accent : dim)
    }
  }
  dot(width / 2, height / 2, '◆', accents[2]!)
}

function signalRain({ width, height, phase, dot, dim, accents }: Field) {
  for (let x = 3; x < width - 2; x += 3) {
    const column = Math.floor(x / 3)
    const head = Math.floor((phase * (1 + column % 2) + column * 0.3819) % 1 * height)
    for (let tail = 4; tail >= 0; tail--) {
      const y = (head - tail + height) % height
      const bit = (column + y) % 2 === 0 ? '0' : '1'
      dot(x, y, tail === 0 ? '▮' : tail < 3 ? bit : '·', tail < 3 ? accents[column % accents.length]! : dim)
    }
  }
}

function radar({ width, height, phase, dot, dim, accents }: Field) {
  const sweep = phase * TAU
  for (let ring = 1; ring <= 3; ring++) {
    const radius = ring / 3
    for (let step = 0; step < 60; step++) {
      const angle = step / 60 * TAU
      const distanceToSweep = (sweep - angle + TAU) % TAU
      const x = width / 2 + Math.cos(angle) * radius * width * 0.41
      const y = height / 2 + Math.sin(angle) * radius * height * 0.43
      dot(x, y, distanceToSweep < 0.37 ? '•' : '·', distanceToSweep < 1.1 ? accents[ring - 1]! : dim)
    }
  }
  for (let step = 0; step <= 16; step++) {
    const distance = step / 16
    dot(width / 2 + Math.cos(sweep) * width * 0.41 * distance,
      height / 2 + Math.sin(sweep) * height * 0.43 * distance, step === 16 ? '◇' : '·', accents[0]!)
  }
  dot(width / 2, height / 2, '⊕', accents[2]!)
}

function hyperspace({ width, height, phase, dot, dim, accents }: Field) {
  const originX = (width - 1) / 2
  const originY = (height - 1) / 2
  for (let star = 0; star < 24; star++) {
    // Stagger the stars so only a few reach the edge and wrap at once.
    const angle = star * 2.39996
    const distance = (phase * 2 + star * 0.137) % 1
    const speed = distance * distance
    const dx = Math.cos(angle) * originX * 0.94
    const dy = Math.sin(angle) * originY * 0.94
    for (let tail = 4; tail >= 0; tail--) {
      const radius = Math.max(0, speed - tail * speed * 0.075)
      dot(originX + dx * radius, originY + dy * radius, tail === 0 ? '✦' : '·',
        tail === 0 ? accents[star % accents.length]! : dim)
    }
  }
}

function oscilloscope({ width, height, phase, dot, dim, accents }: Field) {
  const left = 3
  const right = width - 4
  const middle = (height - 1) / 2
  const sweep = left + Math.floor(phase * (right - left))
  for (let x = left; x <= right; x++) {
    dot(x, middle, '┄', dim)
    const angle = (x - left) / (right - left) * TAU * 2 - phase * TAU
    const envelope = 0.4 + 0.6 * Math.sin(Math.PI * (x - left) / (right - left))
    const signal = Math.sin(angle) * 0.74 + Math.sin(3 * angle) * 0.16
    const y = middle + signal * middle * envelope
    dot(x, middle - signal * middle * envelope * 0.72, '·', accents[1]!)
    dot(x, y, x === sweep ? '╋' : '•', x <= sweep ? accents[0]! : accents[2]!)
  }
}

const LOGO = ['╭────╮', '│ AV │', '╰────╯']

function bounce(progress: number) {
  return 1 - Math.abs((progress % 1) * 2 - 1)
}

function bouncingLogo({ width, height, phase, dot, dim, accents }: Field) {
  const maxX = width - LOGO[0]!.length - 2
  const maxY = height - LOGO.length
  const position = (time: number) => ({
    x: 2 + maxX * bounce(time * 2 + 0.16),
    y: maxY * bounce(time * 3 + 0.24),
  })
  for (let tail = 4; tail > 0; tail--) {
    const point = position(phase + 1 - tail * 0.027)
    dot(point.x + 2, point.y + 1, tail === 1 ? '•' : '·', dim)
  }
  const { x, y } = position(phase)
  const ink = accents[Math.floor(phase * 6) % accents.length]!
  LOGO.forEach((row, dy) => {
    Array.from(row).forEach((char, dx) => dot(x + dx, y + dy, char, ink))
  })
}

const drawVariation = {
  Orbits: orbits,
  'Signal rain': signalRain,
  Radar: radar,
  Hyperspace: hyperspace,
  Oscilloscope: oscilloscope,
  'Bouncing logo': bouncingLogo,
}
const VARIATIONS = Object.keys(drawVariation) as Variation[]

class StartupCanvas extends FrameBufferRenderable {
  private phase = 0
  private readonly colors

  constructor(renderer: CliRenderer, theme: TuiThemePalette, private readonly variation: Variation) {
    super(renderer, {
      id: 'startup-animation',
      width: Math.max(1, Math.min(renderer.width, WIDTH)),
      height: Math.max(1, Math.min(renderer.height, HEIGHT)),
      flexShrink: 0,
    })
    this.colors = {
      bg: RGBA.fromHex(theme.bg),
      text: RGBA.fromHex(theme.text),
      muted: RGBA.fromHex(theme.muted),
      dim: RGBA.fromHex(theme.dim),
      accents: [RGBA.fromHex(theme.cyan), RGBA.fromHex(theme.violet), RGBA.fromHex(theme.green)],
    }
    this.paint(0)
  }

  protected override onResize(width: number, height: number) {
    super.onResize(width, height)
    this.paint(this.phase)
  }

  paint(phase: number) {
    this.phase = phase
    const buffer = this.frameBuffer
    const { width, height } = buffer
    const { bg, text, muted, dim, accents } = this.colors
    buffer.clear(bg)

    const center = (label: string, y: number, color: RGBA, attributes = TextAttributes.NONE) => {
      buffer.drawText(label.slice(0, width), Math.max(0, Math.floor((width - label.length) / 2)), y, color, bg, attributes)
    }

    const showArt = width >= 24 && height >= 10
    const titleRow = showArt ? height - 4 : Math.max(0, Math.floor((height - 3) / 2))
    if (showArt) {
      const artHeight = titleRow - 1
      drawVariation[this.variation]({
        width, height: artHeight, phase, dim, accents,
        dot(x, y, char, color) {
          buffer.setCell(Math.round(x), Math.min(artHeight - 1, Math.round(y)), char, color, bg)
        },
      })
    }
    center('AGENT VIEWER', titleRow, text, TextAttributes.BOLD)
    if (height >= 2) {
      const status = width >= 19 ? 'Opening workspace' : 'Loading'
      center(status + '.'.repeat(Math.floor(phase * 4)).padEnd(3), titleRow + 1, muted)
    }
    if (height >= 3) center('Esc to skip', titleRow + 2, muted)
    this.requestRender()
  }
}

export const startupScreen = {
  introMs: 400,
  mount(renderer: CliRenderer, theme: TuiThemePalette) {
    const variation = chooseVariation()
    const backdrop = new BoxRenderable(renderer, {
      id: 'startup-backdrop',
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.bg,
    })
    const canvas = new StartupCanvas(renderer, theme, variation)
    backdrop.add(canvas)
    renderer.root.add(backdrop)

    const resize = (width: number, height: number) => {
      canvas.width = Math.max(1, Math.min(width, WIDTH))
      canvas.height = Math.max(1, Math.min(height, HEIGHT))
    }
    renderer.on('resize', resize)

    const motion = { phase: 0 }
    const timeline = createTimeline({ duration: PERIOD, frameRate: FRAMES_PER_SECOND, loop: true, autoplay: false }, renderer)
    timeline.add(motion, { phase: 1, duration: PERIOD, ease: 'linear', onUpdate: () => canvas.paint(motion.phase) })
    timeline.play()
    const engine = getTimelineEngine(renderer)

    return () => {
      renderer.off('resize', resize)
      engine.unregister(timeline)
      backdrop.destroyRecursively()
    }
  },
}
