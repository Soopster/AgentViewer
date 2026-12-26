import { TextAttributes, type OptimizedBuffer } from '@opentui/core'
import { CYAN, VIOLET, type StartupField } from './field'

// 5 × 6 pixels; two pixel rows share a terminal row through half blocks.
const FONT: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#'],
  G: ['.####', '#....', '#..##', '#...#', '#...#', '.###.'],
  E: ['#####', '#....', '####.', '#....', '#....', '#####'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..'],
  V: ['#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '#####'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '##.##', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#..#.', '#...#'],
}

const WORDS = ['AGENT', 'VIEWER']
const NAME = WORDS.join(' ')

const pixelWidth = (text: string) => Array.from(text).reduce((sum, char) => sum + (char === ' ' ? 4 : 6), -1)

export type TitleSize = { lines: readonly string[]; scale: number; columns: number; rows: number }

export function titleSize(width: number, height: number): TitleSize {
  const sized = (lines: readonly string[], scale: number): TitleSize => ({
    lines, scale,
    columns: Math.max(...lines.map(pixelWidth)) * scale,
    rows: lines.length * 3 * scale + lines.length - 1,
  })
  const candidates = [
    { size: sized([NAME], 2), minHeight: 30 },
    { size: sized(WORDS, 2), minHeight: 40 },
    { size: sized([NAME], 1), minHeight: 18 },
    { size: sized(WORDS, 1), minHeight: 22 },
  ]
  return candidates.find(({ size, minHeight }) => width >= size.columns + 4 && height >= minHeight)?.size
    ?? { lines: [NAME], scale: 0, columns: NAME.length, rows: 1 }
}

const noise = (x: number, y: number) => {
  const value = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453
  return value - Math.floor(value)
}

export function drawTitle(buffer: OptimizedBuffer, field: StartupField, size: TitleSize, top: number, phase: number, reveal: number) {
  const shineAt = ((phase * 2) % 1) * 1.8 - 0.4
  if (size.scale === 0) {
    const left = Math.max(0, Math.floor((field.width - NAME.length) / 2))
    Array.from(NAME.slice(0, field.width)).forEach((char, index) => {
      const along = index / NAME.length
      field.paintAccent(buffer, left + index, top, char, CYAN, VIOLET, along, Math.max(0, 1 - Math.abs(along - shineAt) * 6))
    })
    return
  }
  const { scale } = size
  size.lines.forEach((line, lineIndex) => {
    const columns = pixelWidth(line) * scale
    const left = Math.floor((field.width - columns) / 2)
    const lineTop = top + lineIndex * (3 * scale + 1)
    const lit = new Set<number>()
    let cursor = 0
    for (const char of line) {
      FONT[char]?.forEach((bits, row) => {
        for (let column = 0; column < 5; column++) {
          if (bits[column] !== '#') continue
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) lit.add((row * scale + dy) * columns + (cursor + column) * scale + dx)
          }
        }
      })
      cursor += char === ' ' ? 4 : 6
    }
    for (let row = 0; row < 3 * scale; row++) {
      for (let x = 0; x < columns; x++) {
        const upper = lit.has(row * 2 * columns + x)
        const lower = lit.has((row * 2 + 1) * columns + x)
        if (!upper && !lower) continue
        const along = x / columns
        // The letters assemble left to right out of static.
        const arrives = along * 0.55 + noise(x, row + lineIndex * 17) * 0.35
        if (reveal < arrives) {
          if (reveal > arrives - 0.18) field.text(buffer, left + x, lineTop + row, noise(row, x) > 0.5 ? '░' : '▒', field.faint, TextAttributes.NONE)
          continue
        }
        const slant = along + row / (3 * scale) * 0.12
        // A glint sweeps the finished letters; each one also flashes as it lands.
        const flash = reveal < 1 ? 1 - (reveal - arrives) * 8 : 0
        const shine = Math.max(0, 1 - Math.abs(slant - shineAt) * 7, flash)
        field.paintAccent(buffer, left + x, lineTop + row, upper && lower ? '█' : upper ? '▀' : '▄', CYAN, VIOLET, along, shine * 0.9)
      }
    }
  })
}
