// Theme contrast audit over every theme the app can show, light and dark: the built-ins
// in app/globals.css and tui/theme.ts, and every theme pack's Web css and TUI palette.
// Each is read through the transform the app applies before painting it
// (lib/themeReadability.ts), so this checks what a person actually sees, against the
// floors that transform enforces. A background a theme draws for the other polarity of
// text (iMessage's blue bubble) is skipped, as the transform skips it.
//
// `--raw` reports the palettes as written, before the transform, to see what it fixes.
import fs from 'node:fs'
import { PLUGIN_MANIFESTS } from '../lib/plugins/catalog'
import type { PluginTuiTheme } from '../lib/plugins/types'
import {
  canCarryText,
  contrastRatio,
  parseHexColor,
  readableThemeCss,
  readableTuiPalette,
  TUI_TEXT_BACKGROUNDS,
  TUI_TEXT_FLOORS,
  WEB_TEXT_BACKGROUNDS,
  WEB_TEXT_FLOORS,
  type ThemeCategory,
} from '../lib/themeReadability'
import { DARK_THEME, LIGHT_THEME, paletteFromSwatches, type TuiThemePalette } from '../tui/theme'

const raw = process.argv.includes('--raw')
type Row = { surface: 'web' | 'tui'; theme: string; category: ThemeCategory; fg: string; bg: string; ratio: number; floor: number }
const rows: Row[] = []

function check(
  surface: Row['surface'],
  theme: string,
  category: ThemeCategory,
  colors: Map<string, string>,
  floors: Readonly<Record<string, number>>,
  backgrounds: readonly string[],
) {
  for (const [fg, floor] of Object.entries(floors)) {
    const color = parseHexColor(colors.get(fg))
    if (!color) continue
    for (const bg of backgrounds) {
      const back = parseHexColor(colors.get(bg))
      if (back && canCarryText(back, floor, category)) rows.push({ surface, theme, category, fg, bg, ratio: contrastRatio(color, back), floor })
    }
  }
}
const cssVars = (css: string) => new Map([...css.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()] as const))
const checkWeb = (theme: string, category: ThemeCategory, css: string) =>
  check('web', theme, category, cssVars(raw ? css : readableThemeCss(css, category, theme)), WEB_TEXT_FLOORS[category], WEB_TEXT_BACKGROUNDS[category])
const checkTui = (theme: string, category: ThemeCategory, palette: TuiThemePalette) =>
  check(
    'tui',
    theme,
    category,
    new Map(Object.entries(raw ? palette : readableTuiPalette(palette, category))),
    TUI_TEXT_FLOORS[category],
    TUI_TEXT_BACKGROUNDS[category],
  )

// The built-ins are painted as written (globals.css and tui/theme.ts), so they must pass as written.
const globals = fs.readFileSync('app/globals.css', 'utf8')
const builtinCss = { dark: globals.match(/:root\s*\{([^}]*)\}/)?.[1], light: globals.match(/\[data-theme="light"\]\s*\{([^}]*)\}/)?.[1] }
for (const id of ['dark', 'light'] as const) {
  if (builtinCss[id]) check('web', id, id, cssVars(builtinCss[id]!), WEB_TEXT_FLOORS[id], WEB_TEXT_BACKGROUNDS[id])
}
check('tui', 'dark', 'dark', new Map(Object.entries(DARK_THEME)), TUI_TEXT_FLOORS.dark, TUI_TEXT_BACKGROUNDS.dark)
check('tui', 'light', 'light', new Map(Object.entries(LIGHT_THEME)), TUI_TEXT_FLOORS.light, TUI_TEXT_BACKGROUNDS.light)

let themeCount = 2
for (const manifest of PLUGIN_MANIFESTS) {
  if (!('themes' in manifest)) continue
  for (const theme of manifest.themes as readonly { id: string; category: ThemeCategory; css?: string; tui?: PluginTuiTheme }[]) {
    themeCount++
    if (theme.css) checkWeb(theme.id, theme.category, theme.css)
    const tui = theme.tui
    if (tui?.palette) checkTui(theme.id, theme.category, tui.palette as TuiThemePalette)
    else if (tui?.swatch) {
      const { bg, text, muted, accent, warm } = tui.swatch
      checkTui(theme.id, theme.category, paletteFromSwatches(bg, text, muted, accent, warm, theme.category === 'light'))
    }
  }
}

const fails = rows.filter((row) => row.ratio < row.floor).sort((a, b) => a.ratio / a.floor - b.ratio / b.floor)
const count = (category: ThemeCategory) => rows.filter((row) => row.category === category).length
console.log(`${themeCount} themes${raw ? ' as written' : ''}, ${rows.length} pairs checked (light ${count('light')}, dark ${count('dark')})`)
for (const row of fails) {
  console.log(
    `${row.ratio.toFixed(2).padStart(5)}:1 (need ${row.floor})  ${row.surface} ${row.category.padEnd(5)} ${row.theme.padEnd(22)} ${row.fg} on ${row.bg}`,
  )
}
if (fails.length) {
  const themes = new Set(fails.map((row) => `${row.surface}:${row.theme}`))
  console.log(`\nFAIL: ${fails.length} pair(s) below floor in ${themes.size} theme palette(s)`)
  process.exit(1)
}
console.log('PASS')
