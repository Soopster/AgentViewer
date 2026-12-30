import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { BoxRenderable, FrameBufferRenderable, RGBA, TextAttributes, type CliRenderer, type OptimizedBuffer } from '@opentui/core'
import type { TuiThemePalette } from '../../../tui/theme'
import { type Field, StartupField } from './field'
import { drawVariation, VARIATIONS, type Variation } from './scenes'
import { drawTitle, titleSize } from './title'

const PERIOD = 3200
const TAU = Math.PI * 2
/** Low on purpose: the app is loading on the same thread, and every frame is terminal output. */
const FRAMES_PER_SECOND = 15
/** The scene and title have fully formed by here, so the frame held during the load is complete. */
const REVEAL_MS = 500

function chooseVariation(): Variation {
  const directory = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'brumby')
  const file = join(directory, 'loading-screen-last')
  let previous: string | undefined
  try {
    previous = readFileSync(file, 'utf8').trim()
  } catch {
    /* First launch. */
  }
  const candidates = VARIATIONS.filter((variation) => variation !== previous)
  const selected = candidates[Math.floor(Math.random() * candidates.length)]!
  const temporary = `${file}.${process.pid}.tmp`
  try {
    mkdirSync(directory, { recursive: true })
    writeFileSync(temporary, selected)
    renameSync(temporary, file)
  } catch {
    // A read-only configuration directory still gets a randomly chosen screen.
    try {
      rmSync(temporary, { force: true })
    } catch {
      /* Best effort. */
    }
  }
  return selected
}

class StartupCanvas extends FrameBufferRenderable {
  private phase = 0
  private reveal = 0
  private field: StartupField | null = null
  private readonly theme: TuiThemePalette

  constructor(
    renderer: CliRenderer,
    theme: TuiThemePalette,
    private readonly variation: Variation,
  ) {
    super(renderer, {
      id: 'startup-animation',
      width: Math.max(1, renderer.width),
      height: Math.max(1, renderer.height),
      flexShrink: 0,
    })
    this.theme = theme
    this.paint(0, 0)
  }

  protected override onResize(width: number, height: number) {
    super.onResize(width, height)
    this.paint(this.phase, this.reveal)
  }

  paint(phase: number, reveal: number) {
    this.phase = phase
    this.reveal = reveal
    // The base constructor can resize before this class's fields exist.
    if (!this.theme) return
    const buffer = this.frameBuffer
    const { width, height } = buffer
    if (!this.field || this.field.width !== width || this.field.height !== height) {
      this.field = new StartupField(width, height, this.theme)
    }
    const field: Field = this.field
    this.field.clear()

    const title = titleSize(width, height)
    // Title, a gap, the progress line, status and the escape hint.
    const footer = title.rows + 5
    const showArt = width >= 24 && height >= 10
    const titleRow = showArt ? height - footer - (height >= 30 ? 1 : 0) : Math.max(0, Math.floor((height - title.rows - 3) / 2))
    if (showArt) {
      field.artHeight = Math.max(3, titleRow - 1)
      drawVariation[this.variation](field, phase, reveal)
      const boxWidth = Math.max(title.columns, 40) + 4
      this.field.reserve(Math.floor((width - boxWidth) / 2), titleRow - 1, boxWidth, footer + 1)
    }
    this.field.flush(buffer)

    drawTitle(buffer, this.field, title, titleRow, phase, reveal)

    const center = (label: string, y: number, color: RGBA, attributes = TextAttributes.NONE) => {
      if (y < 0 || y >= height) return
      const x = Math.max(0, Math.floor((width - label.length) / 2))
      Array.from(label.slice(0, width)).forEach((char, index) => this.field!.text(buffer, x + index, y, char, color, attributes))
    }
    let row = titleRow + title.rows
    if (title.rows > 1) {
      row += 1
      this.field.progress(buffer, row, Math.min(title.columns, width - 4), phase, reveal)
      row += 1
    }
    if (height >= 2) {
      const status = width >= 19 ? 'Opening workspace' : 'Loading'
      const scene = width >= 48 ? `${this.variation.toUpperCase()}  ·  ` : ''
      center(scene + status + '.'.repeat(Math.floor(phase * 8) % 4).padEnd(3), row, this.field.muted)
    }
    if (height >= 3) center('Esc to skip', row + 1, this.field.faint)
    this.requestRender()
  }
}

export const startupScreen = {
  mount(renderer: CliRenderer, theme: TuiThemePalette) {
    const variation = chooseVariation()
    const backdrop = new BoxRenderable(renderer, {
      id: 'startup-backdrop',
      width: '100%',
      height: '100%',
      position: 'absolute',
      left: 0,
      top: 0,
      zIndex: 100_000,
      backgroundColor: theme.bg,
    })
    const canvas = new StartupCanvas(renderer, theme, variation)
    backdrop.add(canvas)
    renderer.root.add(backdrop)

    const resize = (width: number, height: number) => {
      canvas.width = Math.max(1, width)
      canvas.height = Math.max(1, height)
    }
    renderer.on('resize', resize)

    // Post-process passes (the tab strip's) draw over every renderable, so once
    // the app is behind us the splash has to be the last pass too.
    const repaintOnTop = (buffer: OptimizedBuffer) => buffer.drawFrameBuffer(0, 0, canvas.frameBuffer)
    let covering = false
    const stayOnTop = () => {
      if (!covering) return
      renderer.removePostProcessFn(repaintOnTop)
      renderer.addPostProcessFn(repaintOnTop)
    }

    const started = performance.now()
    // A plain timer rather than a timeline: a timeline keeps the renderer drawing
    // at its own full rate between the frames that actually change.
    const timer = setInterval(() => {
      const elapsed = performance.now() - started
      canvas.paint((elapsed % PERIOD) / PERIOD, Math.min(1, elapsed / REVEAL_MS))
      stayOnTop()
    }, 1000 / FRAMES_PER_SECOND)

    return {
      cover() {
        // The app's first commit empties the root, which detaches the splash.
        renderer.root.add(backdrop)
        covering = true
        stayOnTop()
      },
      unmount() {
        renderer.off('resize', resize)
        clearInterval(timer)
        renderer.removePostProcessFn(repaintOnTop)
        backdrop.destroyRecursively()
        renderer.requestRender()
      },
    }
  },
}
