// A theme's palette is often taken from a brand or an editor where its colours are drawn large,
// or on a different background, so as small text on its own panels they can fall to 1-2:1
// (amber on white is the usual one; dim grey on black the dark equivalent). Rather than
// hand-tune every palette, any foreground below its floor is moved away from the background,
// darker on a light theme and lighter on a dark one, keeping its hue and saturation, until it
// reads. Colours that already pass are left exactly as written. scripts/themeContrastAudit.ts
// checks every theme against these same floors.

export type ThemeCategory = 'dark' | 'light'

/** Web floors. Dark themes hold their text tones higher: dim grey at the WCAG minimum reads as
 *  decoration on a dark panel. */
export const WEB_TEXT_FLOORS: Readonly<Record<ThemeCategory, Readonly<Record<string, number>>>> = {
  light: {
    text: 7,
    'text-2': 4.5,
    'text-3': 3,
    violet: 3,
    cyan: 3,
    green: 3,
    red: 3,
    amber: 3,
    't-bash': 3,
    't-edit': 3,
    't-write': 3,
    't-read': 3,
    't-grep': 3,
    't-glob': 3,
    't-agent': 3,
    't-other': 3,
  },
  dark: {
    text: 8.5,
    'text-2': 7,
    'text-3': 4.5,
    violet: 3,
    cyan: 3,
    green: 3,
    red: 3,
    amber: 3,
    't-bash': 3,
    't-edit': 3,
    't-write': 3,
    't-read': 3,
    't-grep': 3,
    't-glob': 3,
    't-agent': 3,
    't-other': 3,
  },
}
/** Where text is painted: the page, panels, cards and hover/selected rows (--surface-3). */
const WEB_BACKGROUNDS = ['bg', 'surface', 'surface-2', 'surface-3'] as const
export const WEB_TEXT_BACKGROUNDS: Readonly<Record<ThemeCategory, readonly string[]>> = { light: WEB_BACKGROUNDS, dark: WEB_BACKGROUNDS }

/** The terminal palette's names for the same roles. Prompt bands (userBg) carry text too. */
export const TUI_TEXT_FLOORS: Readonly<Record<ThemeCategory, Readonly<Record<string, number>>>> = {
  light: { text: 7, muted: 4.5, dim: 3, violet: 3, cyan: 3, green: 3, red: 3, amber: 3, pink: 3 },
  dark: { text: 8.5, muted: 7, dim: 4.5, violet: 3, cyan: 3, green: 3, red: 3, amber: 3, pink: 3 },
}
const TUI_BACKGROUNDS = ['bg', 'surface', 'surface2', 'surface3', 'userBg'] as const
export const TUI_TEXT_BACKGROUNDS: Readonly<Record<ThemeCategory, readonly string[]>> = { light: TUI_BACKGROUNDS, dark: TUI_BACKGROUNDS }

type Rgb = [number, number, number]

export function parseHexColor(value: string | undefined): Rgb | null {
  const match = value?.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!match) return null
  const hex = match[1].length === 3 ? [...match[1]].map((c) => c + c).join('') : match[1]
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Whether text of this category's polarity can reach `floor` on this background at all. One it cannot,
 *  such as a saturated bubble (iMessage's blue) under a light theme, is drawn for the other polarity, and
 *  moving toward it would only end at black or white. */
export function canCarryText(rgb: Rgb, floor: number, category: ThemeCategory): boolean {
  return contrastRatio(category === 'light' ? [0, 0, 0] : [255, 255, 255], rgb) >= floor
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05]
  return Math.max(x, y) / Math.min(x, y)
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255]
  const max = Math.max(rn, gn, bn),
    min = Math.min(rn, gn, bn),
    l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4
  return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number): Rgb {
  if (s === 0) return [l, l, l].map((v) => Math.round(v * 255)) as Rgb
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s,
    p = 2 * l - q
  const channel = (t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)].map((v) => Math.round(v * 255)) as Rgb
}

const toHex = (rgb: Rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`

/** The colour moved away from the backgrounds until it clears `floor` on each, or null when it already does. */
export function adjustToFloor(color: Rgb, backgrounds: Rgb[], floor: number, category: ThemeCategory): string | null {
  const passes = (rgb: Rgb) => backgrounds.every((bg) => contrastRatio(rgb, bg) >= floor)
  if (passes(color)) return null
  const [h, s, l] = toHsl(color)
  const step = category === 'light' ? -0.005 : 0.005
  for (let next = l + step; next > 0 && next < 1; next += step) {
    const candidate = fromHsl(h, s, next)
    if (passes(candidate)) return toHex(candidate)
  }
  return category === 'light' ? '#000000' : '#ffffff'
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount)) as Rgb
}

/** `from` moved toward `to` until `done` holds, or null if it already does (or never can). */
function mixUntil(from: Rgb, to: Rgb, done: (rgb: Rgb) => boolean): string | null {
  if (done(from)) return null
  for (let amount = 0.02; amount <= 1; amount += 0.02) {
    const candidate = mix(from, to, amount)
    if (done(candidate)) return toHex(candidate)
  }
  return null
}

type Structure = { color: string; against: string; toward: string; min?: number; max?: number; neutralOnly?: boolean }

/** Lines and layers: borders that vanish or read as a second text colour, and a hover/selected
 *  layer the eye cannot find. Each is nudged into a range toward text or surface, never re-hued.
 *  A dark theme's lines are allowed more contrast before they read as text. */
const webStructure = (border2Max: number): readonly Structure[] => [
  { color: 'border', against: 'surface', toward: 'text', min: 1.15 },
  // Many packs copied the terminal's focused-frame colour here: a near-text outline on every popover.
  // A coloured one (Dracula's purple, Tokyo Night Day's blue) is a chosen accent outline and is kept.
  { color: 'border-2', against: 'surface', toward: 'surface', max: border2Max, neutralOnly: true },
  { color: 'border-2', against: 'surface', toward: 'text', min: 1.3 },
  { color: 'surface-3', against: 'surface', toward: 'text', min: 1.08 },
]
const WEB_STRUCTURE: Readonly<Record<ThemeCategory, readonly Structure[]>> = { light: webStructure(2.4), dark: webStructure(3) }
const TUI_STRUCTURE: readonly Structure[] = [
  { color: 'border', against: 'bg', toward: 'text', min: 1.2 },
  { color: 'surface3', against: 'bg', toward: 'text', min: 1.08 },
  { color: 'diffAddBg', against: 'bg', toward: 'green', min: 1.06 },
  { color: 'diffRemoveBg', against: 'bg', toward: 'red', min: 1.06 },
  { color: 'diffMetaBg', against: 'bg', toward: 'cyan', min: 1.06 },
]

function structureFixes(colors: ReadonlyMap<string, string>, rules: readonly Structure[]): Map<string, string> {
  const current = new Map(colors)
  const fixes = new Map<string, string>()
  for (const rule of rules) {
    const color = parseHexColor(current.get(rule.color)),
      against = parseHexColor(current.get(rule.against)),
      toward = parseHexColor(current.get(rule.toward))
    if (!color || !against || !toward) continue
    if (rule.neutralOnly && toHsl(color)[1] > 0.2) continue
    const fixed = mixUntil(color, toward, (rgb) => {
      const ratio = contrastRatio(rgb, against)
      return (rule.min === undefined || ratio >= rule.min) && (rule.max === undefined || ratio <= rule.max)
    })
    if (fixed) {
      fixes.set(rule.color, fixed)
      current.set(rule.color, fixed)
    }
  }
  return fixes
}

/** High-contrast themes ask for hard lines on purpose. */
const keepsHardLines = (id: string | undefined) => Boolean(id?.startsWith('high-contrast'))

/** The colours in `colors` that fall below their floor on any of `backgroundNames`, adjusted. */
export function readabilityFixes(
  colors: ReadonlyMap<string, string>,
  floors: Readonly<Record<string, number>>,
  backgroundNames: readonly string[],
  category: ThemeCategory,
): Map<string, string> {
  const backgrounds = backgroundNames.map((name) => parseHexColor(colors.get(name))).filter((rgb): rgb is Rgb => rgb !== null)
  const fixes = new Map<string, string>()
  for (const [name, floor] of Object.entries(floors)) {
    const color = parseHexColor(colors.get(name))
    const reachable = backgrounds.filter((rgb) => canCarryText(rgb, floor, category))
    if (!color || !reachable.length) continue
    const fixed = adjustToFloor(color, reachable, floor, category)
    if (fixed) fixes.set(name, fixed)
  }
  return fixes
}

/** A theme's CSS declarations with any colour short of its floor overridden after the theme's own. */
export function readableThemeCss(css: string, category: ThemeCategory | undefined, id?: string): string {
  if (!category) return css
  const vars = new Map([...css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const))
  const structure = keepsHardLines(id) ? new Map<string, string>() : structureFixes(vars, WEB_STRUCTURE[category])
  for (const [name, value] of structure) vars.set(name, value)
  const fixes = [...structure, ...readabilityFixes(vars, WEB_TEXT_FLOORS[category], WEB_TEXT_BACKGROUNDS[category], category)]
  return fixes.length ? `${css.trimEnd()} ${fixes.map(([name, value]) => `--${name}: ${value};`).join(' ')}` : css
}

/** A terminal palette with the same floors; the TUI's text is as small as the Web's. */
export function readableTuiPalette<P extends Record<string, string>>(palette: P, category: ThemeCategory): P {
  const colors = new Map(Object.entries(palette))
  const structure = structureFixes(colors, TUI_STRUCTURE)
  for (const [name, value] of structure) colors.set(name, value)
  const fixes = new Map([...structure, ...readabilityFixes(colors, TUI_TEXT_FLOORS[category], TUI_TEXT_BACKGROUNDS[category], category)])
  return fixes.size ? { ...palette, ...Object.fromEntries(fixes) } : palette
}
