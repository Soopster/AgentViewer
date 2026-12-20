// A light theme's palette is often taken from a brand or an editor where its accents are
// drawn large, or on a different background, so as text on its own panels they can fall
// to 1-2:1 (amber on white is the usual one). Rather than hand-tune every palette, any
// foreground below its floor is darkened, keeping its hue and saturation, until it reads
// on the theme's own backgrounds. Colours that already pass are left exactly as written.
// Dark themes are not adjusted here; scripts/themeContrastAudit.mjs holds both floors.

export const LIGHT_TEXT_FLOORS: Readonly<Record<string, number>> = {
  text: 7,
  'text-2': 4.5,
  'text-3': 3,
  violet: 3, cyan: 3, green: 3, red: 3, amber: 3,
  't-bash': 3, 't-edit': 3, 't-write': 3, 't-read': 3, 't-grep': 3, 't-glob': 3, 't-agent': 3, 't-other': 3,
}
/** Where text is painted: the page, panels and cards. --surface-3 is hover and selection chrome. */
const TEXT_BACKGROUNDS = ['bg', 'surface', 'surface-2'] as const

type Rgb = [number, number, number]

export function parseHexColor(value: string | undefined): Rgb | null {
  const match = value?.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!match) return null
  const hex = match[1].length === 3 ? [...match[1]].map(c => c + c).join('') : match[1]
  return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a) + 0.05, luminance(b) + 0.05]
  return Math.max(x, y) / Math.min(x, y)
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255]
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn), l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4
  return [h / 6, s, l]
}

function fromHsl(h: number, s: number, l: number): Rgb {
  if (s === 0) return [l, l, l].map(v => Math.round(v * 255)) as Rgb
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q
  const channel = (t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)].map(v => Math.round(v * 255)) as Rgb
}

const toHex = (rgb: Rgb) => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** The darkened colour, or null when it already clears `floor` on every background. */
export function darkenToFloor(color: Rgb, backgrounds: Rgb[], floor: number): string | null {
  const passes = (rgb: Rgb) => backgrounds.every(bg => contrastRatio(rgb, bg) >= floor)
  if (passes(color)) return null
  const [h, s, l] = toHsl(color)
  for (let next = l - 0.005; next > 0; next -= 0.005) {
    const candidate = fromHsl(h, s, next)
    if (passes(candidate)) return toHex(candidate)
  }
  return '#000000'
}

/** Declarations to append after a light theme's own, overriding only the colours that fall short. */
export function lightThemeReadabilityCss(css: string): string {
  const vars = new Map([...css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()] as const))
  const backgrounds = TEXT_BACKGROUNDS.map(name => parseHexColor(vars.get(name))).filter((rgb): rgb is Rgb => rgb !== null)
  if (!backgrounds.length) return ''
  const fixes: string[] = []
  for (const [name, floor] of Object.entries(LIGHT_TEXT_FLOORS)) {
    const color = parseHexColor(vars.get(name))
    if (!color) continue
    const fixed = darkenToFloor(color, backgrounds, floor)
    if (fixed) fixes.push(`--${name}: ${fixed};`)
  }
  return fixes.join(' ')
}

export function readableThemeCss(css: string, category: 'dark' | 'light' | undefined): string {
  if (category !== 'light') return css
  const fixes = lightThemeReadabilityCss(css)
  return fixes ? `${css.trimEnd()} ${fixes}` : css
}
