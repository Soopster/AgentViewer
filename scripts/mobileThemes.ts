// Writes the phone app's palettes from the theme packs the web app uses: `bun run mobile:themes`.
// `mobile:smoke` fails when the file is out of date.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { formatted } from './formatted'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import type { PluginTuiTheme } from '../lib/plugins/types'
import { WES_PALETTES } from './wesAndersonThemes'
import { contrastRatio, parseHexColor, readableThemeCss, readableTuiPalette, type ThemeCategory } from '../lib/themeReadability'
import { COLORS, type Theme } from '../mobile/src/ui/brumby'
import { paletteFromSwatches, type TuiThemePalette } from '../tui/theme'

export const PALETTES_FILE = fileURLToPath(new URL('../mobile/src/ui/palettes.ts', import.meta.url))

/** Where each pack's themes are listed, in this order. */
const PACKS: ReadonlyArray<readonly [manifest: string, label: string]> = [
  ['themes-classic', 'Classic'],
  ['themes-wes-anderson', 'Wes Anderson'],
  ['themes-brand', 'Brands'],
  ['themes-material', 'Materials'],
  ['themes-terminal', 'Terminal'],
]
const PROMPTS = 'Shell prompts'

type Shipped = { id: string; label: string; category: ThemeCategory; css?: string; tui?: PluginTuiTheme }

/** The colours of a theme by their web names. One the web mixes from others is taken from the theme's terminal palette, where it is worked out. */
function colors({ id, category, css, tui }: Shipped): Map<string, string> {
  const held = new Map<string, string>()
  if (tui) {
    const { swatch } = tui
    const own = readableTuiPalette(
      swatch ? paletteFromSwatches(swatch.bg, swatch.text, swatch.muted, swatch.accent, swatch.warm, category === 'light') : (tui.palette as TuiThemePalette),
      category,
    )
    for (const [name, color] of Object.entries({
      bg: own.bg,
      surface: own.surface,
      'surface-2': own.surface2,
      'surface-3': own.surface3,
      border: own.border,
      'border-2': own.border2,
      text: own.text,
      'text-2': own.muted,
      'text-3': own.dim,
      cyan: own.cyan,
      green: own.green,
      amber: own.amber,
      red: own.red,
    }))
      held.set(name, color)
  }
  for (const [, name, value] of css ? readableThemeCss(css, category, id).matchAll(/--([\w-]+):\s*([^;]+);/g) : [])
    if (parseHexColor(value!.trim())) held.set(name!, value!.trim())
  return held
}

function palette(theme: Shipped): Record<Exclude<keyof Theme, 'dim'>, string> {
  const { id } = theme
  const values = colors(theme)
  /** The first of these the theme sets as a plain colour. */
  const color = (...names: string[]): string => {
    for (const name of names) if (parseHexColor(values.get(name))) return values.get(name)!
    throw new Error(`${id} sets none of ${names.join(', ')} to a plain colour`)
  }
  const contrast = (a: string, b: string) => contrastRatio(parseHexColor(a)!, parseHexColor(b)!)
  const text = color('text')
  /** Moved towards `goal` only as far as it takes to be read on every one of `grounds`. */
  const readable = (from: string, grounds: readonly string[], least: number, goal = text): string => {
    const [a, b] = [parseHexColor(from)!, parseHexColor(goal)!]
    for (let step = 0; step <= 40; step++) {
      const mixed = `#${a
        .slice(0, 3)
        .map((part, at) =>
          Math.round(part + ((b[at]! - part) * step) / 40)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`
      if (grounds.every((ground) => contrast(mixed, ground) >= least)) return mixed
    }
    return goal
  }
  const grounds = [color('bg'), color('surface'), color('surface-3', 'surface-2')]
  const onPrimary = contrast('#ffffff', color('cyan', 'accent')) >= contrast('#111111', color('cyan', 'accent')) ? '#ffffff' : '#111111'
  const primary = readable(color('cyan', 'accent'), [onPrimary], 4.5, onPrimary === '#ffffff' ? '#000000' : '#ffffff')
  return {
    screen: color('bg'),
    card: color('surface'),
    raised: color('surface-3', 'surface-2'),
    border: color('border-2', 'border'),
    text,
    muted: readable(color('text-2'), [...grounds, color('surface-2')], 4.5),
    faint: readable(color('text-4', 'text-3', 'text-2'), grounds, 3),
    accent: readable(color('cyan', 'accent'), grounds, 4.5),
    primary,
    onPrimary,
    user: color('surface-2'),
    good: readable(color('green'), grounds, 4.5),
    warn: readable(color('amber'), grounds, 4.5),
    bad: readable(color('red'), grounds, 4.5),
  }
}

const longHex = (color: string) =>
  `#${parseHexColor(color)!
    .slice(0, 3)
    .map((part) => Math.round(part).toString(16).padStart(2, '0'))
    .join('')}`

export function palettesSource(): string {
  const films = new Map(WES_PALETTES.map(([id, , , swatches]) => [`wes-${id}`, swatches]))
  const rows = PACKS.flatMap(([manifestId, pack]) => {
    const manifest = PLUGIN_MANIFESTS.find((held) => held.id === manifestId)
    if (!manifest || !('themes' in manifest)) throw new Error(`No theme pack ${manifestId}`)
    return (manifest.themes as readonly Shipped[]).map((theme) => {
      const held = palette(theme)
      const packed = COLORS.map((name) => longHex(held[name]).slice(1)).join(' ')
      const swatches = films.get(theme.id.replace(/-(light|dark)$/, ''))
      return {
        pack: theme.tui?.menu === 'omz' ? PROMPTS : pack,
        label: theme.label,
        line: [theme.id, theme.label, theme.category, packed, ...(swatches ? [swatches.replaceAll('#', '')] : [])],
      }
    })
  })
  const packs = [...PACKS.map(([, label]) => label), PROMPTS].map((label) => {
    const lines = rows
      .filter((row) => row.pack === label)
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((row) => `    ${JSON.stringify(row.line)},`)
    return `  { label: '${label}', themes: [\n${lines.join('\n')}\n  ] },`
  })
  return formatted(
    PALETTES_FILE,
    `// GENERATED by scripts/mobileThemes.ts from plugins/themes-*. Run \`bun run mobile:themes\`.
/** Each theme: id, name, scheme, its colours in the order of COLORS (brumby.ts) and, where a palette was given, the palette. */
export type PackedTheme = readonly [id: string, label: string, scheme: string, colors: string, swatches?: string]
export const THEME_PACKS: ReadonlyArray<{ label: string; themes: readonly PackedTheme[] }> = [
${packs.join('\n')}
]
`,
  )
}

if (import.meta.main) writeFileSync(PALETTES_FILE, palettesSource())
