import { CYAN, GREEN, VIOLET, WHITE, type Field } from './field'

// Scenes are periodic in `phase`: every speed is a whole number of turns, so the loop has no seam.
const TAU = Math.PI * 2

/** A stable pseudo-random value in [0, 1) for an index. */
const hash = (n: number) => {
  const value = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}

const ease = (t: number) => 1 - (1 - t) ** 3

/** Centre and radii of the largest round subject the art area holds, in braille dots. */
function stage(field: Field) {
  const cx = field.width
  const cy = field.artHeight * 2
  // A braille dot is close to square, so equal radii draw a circle.
  const radius = Math.max(4, Math.min(field.width * 0.94, field.artHeight * 1.95))
  return { cx, cy, radius, cellX: field.width / 2, cellY: field.artHeight / 2 }
}

function starfield(field: Field, density = 1) {
  const count = Math.floor(((field.width * field.height) / 30) * density)
  for (let star = 0; star < count; star++) {
    field.dot(hash(star) * field.width * 2, hash(star + 4000) * field.height * 4, star % 7 === 0 ? CYAN : WHITE, 0.14 + 0.2 * hash(star + 9))
  }
}

function orbits(field: Field, phase: number, reveal: number) {
  const { cx, cy, radius, cellX, cellY } = stage(field)
  starfield(field)
  const wide = Math.min(field.width * 0.94, radius * 2.1)
  field.glow(cellX, cellY, wide * 0.45, field.artHeight * 0.55, VIOLET, 0.2)
  const rings = 5
  for (let ring = 0; ring < rings; ring++) {
    const size = (0.34 + (ring / rings) * 0.66) * ease(reveal)
    const tilt = (ring % 2 ? 1 : -1) * (0.12 + ring * 0.09)
    const accent = ring % 3
    const point = (angle: number): [number, number] => {
      const x = Math.cos(angle) * wide * size
      const y = Math.sin(angle) * radius * size * 0.46
      return [cx + x * Math.cos(tilt * 0.5) - y * Math.sin(tilt), cy + x * Math.sin(tilt) * 0.5 + y * Math.cos(tilt * 0.5)]
    }
    const steps = Math.ceil(wide * size * 3)
    for (let step = 0; step < steps; step += 2) field.dot(...point((step / steps) * TAU), accent, 0.17)
    const direction = ring % 2 ? 1 : -1
    for (let body = 0; body < 1 + (ring % 2); body++) {
      const head = direction * TAU * (phase * (1 + ((rings - ring) % 3))) + hash(ring) * TAU + body * Math.PI
      for (let tail = 70; tail >= 0; tail--) {
        const [x, y] = point(head - direction * tail * 0.016)
        const strength = (1 - tail / 71) ** 1.6
        field.dot(x, y, accent, strength)
        if (tail < 22) field.dot(x, y + 1, accent, strength * 0.8)
      }
      const [x, y] = point(head)
      field.glyph(x / 2, y / 4, '●', accent, 1)
    }
  }
  const pulse = 0.5 + 0.5 * Math.sin(TAU * phase * 3)
  for (let ray = 0; ray < 12; ray++) {
    const angle = (ray / 12) * TAU + (phase * TAU) / 12
    const reach = radius * (0.1 + 0.05 * pulse + 0.04 * (ray % 2))
    field.line(cx, cy, cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach, WHITE, 0.9, 0.1)
  }
  field.glyph(cellX, cellY, '◆', WHITE, 1)
}

const RAIN = '01ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ<>+*=:'

function signalRain(field: Field, phase: number, reveal: number) {
  const { width, height } = field
  field.glow(width / 2, field.artHeight / 2, width * 0.5, field.artHeight * 0.8, GREEN, 0.14)
  for (let x = 0; x < width; x++) {
    if (hash(x + 77) > 0.45) continue
    const span = height + 16
    const speed = 1 + Math.floor(hash(x) * 3)
    const length = 6 + Math.floor(hash(x + 5) * 14)
    // The first drops fall in from above rather than appearing mid-screen.
    const head = Math.floor(((phase * speed + hash(x + 31)) % 1) * span)
    const accent = hash(x + 13) > 0.86 ? VIOLET : hash(x + 13) > 0.72 ? CYAN : GREEN
    for (let tail = length; tail >= 0; tail--) {
      const y = head - tail
      if (y < 0 || y > reveal * height * 1.6) continue
      const flicker = Math.floor(phase * 6 + hash(x * 61 + y) * 9)
      const char = tail === 0 ? '▮' : RAIN[Math.floor(hash(x * 97 + y * 13 + (flicker % 3)) * RAIN.length)]!
      // Under the title the rain thins out, so the letters stay readable.
      const shade = y >= field.artHeight ? 0.28 : 1
      field.glyph(x, y, char, tail === 0 ? WHITE : accent, (1 - tail / (length + 1)) * shade)
    }
  }
}

function radar(field: Field, phase: number, reveal: number) {
  const { cx, cy, radius, cellX, cellY } = stage(field)
  starfield(field, 0.4)
  // Leave room for the ticks outside the last ring.
  const outer = Math.min(radius, field.artHeight * 1.8) * ease(reveal)
  const sweep = phase * TAU * 2
  const behind = (angle: number) => (((sweep - angle) % TAU) + TAU) % TAU
  field.glow(cellX, cellY, outer * 0.75, field.artHeight * 0.65, GREEN, 0.18)
  // Long-range grid out to the edges of the screen.
  for (let x = 0; x < field.width * 2; x += 3) field.dot(x, cy, GREEN, 0.16)
  for (let y = 0; y < field.artHeight * 4; y += 3) field.dot(cx, y, GREEN, 0.16)
  // The afterglow is a filled wedge, dithered thinner as it ages.
  const spokes = 70
  for (let spoke = spokes; spoke >= 0; spoke--) {
    const age = spoke / spokes
    const angle = sweep - age * 1.7
    for (let r = 2 + (spoke % 3); r < outer; r += 1 + Math.floor(age * 6)) {
      field.dot(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, GREEN, (1 - age) ** 1.5 * 0.62)
    }
  }
  field.line(cx, cy, cx + Math.cos(sweep) * outer, cy + Math.sin(sweep) * outer, WHITE, 0.7, 1)
  for (let ring = 1; ring <= 4; ring++) {
    const r = (outer * ring) / 4
    const steps = Math.ceil(r * 7)
    for (let step = 0; step < steps; step++) {
      const angle = (step / steps) * TAU
      field.dot(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, CYAN, ring === 4 ? 0.7 : 0.3)
    }
  }
  for (let tick = 0; tick < 72; tick++) {
    const angle = (tick / 72) * TAU
    const length = tick % 6 === 0 ? 1.09 : 1.04
    field.line(
      cx + Math.cos(angle) * outer,
      cy + Math.sin(angle) * outer,
      cx + Math.cos(angle) * outer * length,
      cy + Math.sin(angle) * outer * length,
      CYAN,
      0.6,
      0.35,
    )
  }
  const agents = ['CLAUDE', 'CODEX', 'OPENCODE', 'COPILOT', 'PI']
  agents.forEach((name, index) => {
    const angle = index * 2.39996 + 0.7
    const distance = outer * (0.36 + hash(index + 3) * 0.52)
    const fresh = Math.max(0, 1 - behind(angle) / 4.5)
    if (fresh <= 0 || reveal < 0.3) return
    const x = (cx + Math.cos(angle) * distance) / 2
    const y = (cy + Math.sin(angle) * distance) / 4
    field.glyph(x, y, '◉', index % 3, fresh)
    if (field.width >= 60 && field.artHeight >= 14) Array.from(name).forEach((char, i) => field.glyph(x + 2 + i, y, char, index % 3, fresh * 0.85))
  })
  field.glyph(cellX, cellY, '⊕', WHITE, 1)
}

function hyperspace(field: Field, phase: number, reveal: number) {
  const { cx, cy, cellX, cellY } = stage(field)
  const reach = Math.hypot(field.width, field.height * 2)
  field.glow(cellX, cellY, field.width * 0.42, field.artHeight * 0.7, VIOLET, 0.24)
  const count = Math.min(220, Math.floor((field.width * field.height) / 30) + 50)
  for (let star = 0; star < count; star++) {
    const angle = star * 2.39996 + hash(star) * 0.4
    const distance = (phase * (2 + (star % 3)) + hash(star + 50)) % 1
    const head = distance ** 2.4 * reach * 1.25 + 5
    const length = distance ** 2 * reach * 0.14 * (0.35 + reveal * 0.65)
    const tail = Math.max(4, head - length)
    const accent = star % 11 === 0 ? GREEN : star % 3 === 0 ? VIOLET : star % 3 === 1 ? CYAN : WHITE
    const x = Math.cos(angle)
    const y = Math.sin(angle)
    field.line(cx + x * tail, cy + y * tail, cx + x * head, cy + y * head, accent, 0.07, 0.2 + distance * 0.8)
    if (star % 17 === 0 && distance > 0.55) field.glyph((cx + x * head) / 2, (cy + y * head) / 4, '✦', accent, 1)
  }
  field.glyph(cellX, cellY, '✦', WHITE, 1)
}

function oscilloscope(field: Field, phase: number, reveal: number) {
  const { cy, cellY } = stage(field)
  const width = field.width * 2
  const amplitude = field.artHeight * 1.8
  field.glow(field.width / 2, cellY, field.width * 0.55, field.artHeight * 0.6, CYAN, 0.16)
  const columns = Math.max(8, Math.floor(width / 10))
  for (let x = 0; x < width; x += columns) for (let y = 0; y < field.artHeight * 4; y += 3) field.dot(x, y, CYAN, 0.12)
  for (let y = cy % 12; y < field.artHeight * 4; y += 12) for (let x = 0; x < width; x += 3) field.dot(x, y, CYAN, y === cy ? 0.34 : 0.12)
  // A ribbon of detuned traces, the faintest first.
  for (let trace = 4; trace >= 0; trace--) {
    const accent = trace === 0 ? CYAN : trace < 5 ? VIOLET : GREEN
    let previous: [number, number] | null = null
    for (let x = 0; x < width * ease(reveal); x++) {
      const t = x / width
      const envelope = Math.sin(Math.PI * t) ** 0.8
      const wave =
        Math.sin(t * TAU * 3 - phase * TAU * 3 + trace * 0.5) * 0.62 +
        Math.sin(t * TAU * 7 + phase * TAU * 2 + trace * 0.9) * 0.24 +
        Math.sin(t * TAU * 17 - phase * TAU * 5) * 0.09
      const next: [number, number] = [x, cy + wave * envelope * amplitude * (1 - trace * 0.14)]
      const strength = trace === 0 ? 1 : 0.62 - trace * 0.1
      if (previous) field.line(...previous, ...next, accent, strength, strength)
      if (trace === 0) field.dot(x, next[1] + 1, accent, 0.85)
      previous = next
    }
  }
  // Spectrum bars hang off the baseline.
  for (let x = 1; x < width; x += 6) {
    const level = Math.abs(Math.sin(x * 0.043 + phase * TAU * 4) * Math.sin(x * 0.011 - phase * TAU)) * field.artHeight * 0.7 * reveal
    for (let y = 0; y < level; y += 2) field.dot(x, field.artHeight * 4 - 1 - y, GREEN, 0.18 + (y / Math.max(1, level)) * 0.4)
  }
  const sweep = Math.floor(((phase * 2) % 1) * field.width)
  for (let y = 0; y < field.artHeight; y++) field.glyph(sweep, y, '│', WHITE, 0.22)
  field.glyph(sweep, cellY, '╋', WHITE, 1)
}

function galaxy(field: Field, phase: number, reveal: number) {
  const { cx, cy, radius, cellX, cellY } = stage(field)
  starfield(field, 0.7)
  const wide = Math.min(field.width * 0.96, radius * 2.2)
  field.glow(cellX, cellY, wide * 0.42, field.artHeight * 0.5, VIOLET, 0.22)
  const arms = 3
  const count = Math.min(1400, Math.floor(field.width * field.artHeight * 0.35))
  for (let star = 0; star < count; star++) {
    const distance = hash(star) ** 0.85
    const scatter = (hash(star + 1000) - 0.5) * (0.35 + (1 - distance) * 0.9)
    // Arms trail the core, and a third of a turn brings each onto the next.
    const angle = ((star % arms) / arms) * TAU + distance * 5.2 * ease(reveal) + scatter - (phase * TAU) / arms
    const x = Math.cos(angle) * distance * wide
    const y = Math.sin(angle) * distance * radius * 0.52
    field.dot(
      cx + x * 0.98 + y * 0.12,
      cy + y - x * 0.07,
      distance < 0.22 ? WHITE : distance < 0.55 ? CYAN : star % arms === 1 ? GREEN : VIOLET,
      (1 - distance * 0.6) * (0.75 + 0.25 * hash(star + 2000)) * reveal ** 0.5,
    )
  }
  field.glyph(cellX, cellY, '◉', WHITE, 1)
}

export const drawVariation = {
  Orbits: orbits,
  'Signal rain': signalRain,
  Radar: radar,
  Hyperspace: hyperspace,
  Oscilloscope: oscilloscope,
  Galaxy: galaxy,
}
export type Variation = keyof typeof drawVariation
export const VARIATIONS = Object.keys(drawVariation) as Variation[]
