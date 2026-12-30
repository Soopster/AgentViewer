import type { PluginTuiTheme } from '../../../lib/plugins/types'
import { readableTuiPalette } from '../../../lib/themeReadability'
import { type TuiThemeMode, type TuiThemePalette, isTerminalPaletteLight, paletteFromSwatches, setPluginPalette } from '../../theme'

// The host ships three themes: light, dark and the terminal's own colours.
// Every other theme comes from a plugin (plugins/themes-*), registered below
// into these same lists, which are mutated in place so importers see them.
const LIGHT_MODES: TuiThemeMode[] = ['light']
const DARK_MODES: TuiThemeMode[] = ['dark']
export const OMZ_MODES: TuiThemeMode[] = []
// The terminal's own colours are light or dark depending on the terminal, so
// that theme belongs to no fixed group: it heads whichever side it is on.
export const TERMINAL_PALETTE_MODE: TuiThemeMode = 'terminal-palette'
export const THEMES: TuiThemeMode[] = [TERMINAL_PALETTE_MODE, ...LIGHT_MODES, ...DARK_MODES, ...OMZ_MODES]
/** `light`, `dark`, `omz`, or `<pack>:light` and `<pack>:dark` for a pack with a category of its own. */
export type ThemeMenuGroup = string
export const THEME_GROUPS: Array<{ key: ThemeMenuGroup; label: string; pack?: { name: string; side: 'light' | 'dark' }; themes: TuiThemeMode[] }> = [
  { key: 'light', label: 'LIGHT', themes: LIGHT_MODES },
  { key: 'dark', label: 'DARK', themes: DARK_MODES },
  { key: 'omz', label: 'OMZ', themes: OMZ_MODES },
]
const modeLists = () => THEME_GROUPS.map((group) => group.themes)
const HOST_GROUPS = THEME_GROUPS.length
function packModes(name: string, side: 'light' | 'dark'): TuiThemeMode[] {
  const key = `${name}:${side}`
  const held = THEME_GROUPS.find((group) => group.key === key)
  if (held) return held.themes
  const themes: TuiThemeMode[] = []
  THEME_GROUPS.push({ key, label: name.toUpperCase(), pack: { name, side }, themes })
  // In place, as the lists are. Packs follow the host's groups by name, light before dark, whichever loaded first.
  const packs = THEME_GROUPS.splice(HOST_GROUPS).sort((a, b) => a.pack!.name.localeCompare(b.pack!.name) || (a.pack!.side === 'light' ? -1 : 1))
  THEME_GROUPS.push(...packs)
  return themes
}
export const themeGroupOf = (mode: TuiThemeMode): ThemeMenuGroup =>
  THEME_GROUPS.find((group) => group.themes.includes(mode))?.key ?? (isLightThemeMode(mode) ? 'light' : 'dark')
export function isLightThemeMode(mode: TuiThemeMode): boolean {
  return mode === TERMINAL_PALETTE_MODE
    ? isTerminalPaletteLight()
    : LIGHT_MODES.includes(mode) || THEME_GROUPS.some((group) => group.pack?.side === 'light' && group.themes.includes(mode))
}
export function themeGroupModes(group: ThemeMenuGroup): TuiThemeMode[] {
  const themes = THEME_GROUPS.find((g) => g.key === group)?.themes ?? DARK_MODES
  return group === (isTerminalPaletteLight() ? 'light' : 'dark') ? [TERMINAL_PALETTE_MODE, ...themes] : themes
}
export function filterThemeModes(modes: TuiThemeMode[], query: string): TuiThemeMode[] {
  const q = query.trim().toLowerCase()
  if (!q) return modes
  return modes.filter((mode) => (THEME_LABELS[mode] ?? mode).toLowerCase().includes(q) || mode.toLowerCase().includes(q))
}
export const THEME_DESCRIPTIONS: Record<TuiThemeMode, string> = {
  'terminal-palette': "Your terminal's own colours",
  light: 'Crisp white background',
  dark: 'Deep navy background',
}
export const THEME_LABELS: Record<TuiThemeMode, string> = {
  'terminal-palette': 'TERMINAL',
  light: 'LIGHT',
  dark: 'DARK',
}

export type TuiPluginThemeSpec = {
  readonly id: string
  readonly label: string
  readonly category: 'dark' | 'light'
  /** The menu label; defaults to `label` in capitals. */
  readonly menuLabel?: string
  /** The pack's own category (PluginManifest.themeMenu). */
  readonly pack?: string
} & Omit<PluginTuiTheme, 'label'>

const BUILTIN_THEME_IDS: ReadonlySet<string> = new Set(THEMES)
const PALETTE_KEYS = 19
const PLUGIN_THEME_ID = /^[a-z0-9][a-z0-9_+-]{0,99}$/
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/
const pluginThemeListeners = new Set<() => void>()
export function isPluginThemeId(value: unknown): value is string {
  return typeof value === 'string' && PLUGIN_THEME_ID.test(value) && !BUILTIN_THEME_IDS.has(value)
}
export function subscribePluginThemes(listener: () => void): () => void {
  pluginThemeListeners.add(listener)
  return () => {
    pluginThemeListeners.delete(listener)
  }
}
export function isRegisteredPluginTheme(id: string): boolean {
  return THEMES.includes(id) && !BUILTIN_THEME_IDS.has(id)
}

let batching = false
let changed = false
/** Sorts the menus and tells listeners once for all the themes `run` registers or removes, not once for each. */
export function batchTuiThemes(run: () => void): void {
  if (batching) {
    run()
    return
  }
  batching = true
  try {
    run()
  } finally {
    batching = false
    if (changed) themesChanged()
  }
}

function themesChanged(): void {
  if (batching) {
    changed = true
    return
  }
  changed = false
  sortThemeMenus()
  for (const listener of pluginThemeListeners) listener()
}

/**
 * Menu order is by label within each group, never by registration order: which
 * plugin loaded first (or whether one was toggled) must not reshuffle the menu.
 * The lists are sorted in place, and THEMES is rebuilt to match the menu.
 */
function sortThemeMenus(): void {
  const byLabel = (a: string, b: string) => (THEME_LABELS[a] ?? a).localeCompare(THEME_LABELS[b] ?? b) || a.localeCompare(b)
  for (const list of modeLists()) list.sort(byLabel)
  THEMES.splice(0, THEMES.length, TERMINAL_PALETTE_MODE, ...modeLists().flat())
}

/**
 * Registers a plugin's TUI theme into the menus and palette lookup. The lists
 * are mutated in place so every importer sees the change. Returns the unregister
 * function; refuses built-in ids and anything but #rrggbb swatches.
 */
export function registerTuiPluginTheme(spec: TuiPluginThemeSpec): () => void {
  if (!PLUGIN_THEME_ID.test(spec.id)) throw new Error(`Invalid theme id "${spec.id}"`)
  if (BUILTIN_THEME_IDS.has(spec.id)) throw new Error(`Theme "${spec.id}" is built in and cannot be replaced`)
  let palette: () => TuiThemePalette
  if (spec.palette) {
    const colors = Object.values(spec.palette)
    if (colors.length !== PALETTE_KEYS || !colors.every((color) => HEX_COLOR.test(color)))
      throw new Error(`Theme "${spec.id}" palette must give ${PALETTE_KEYS} #rrggbb colours`)
    const given = spec.palette
    palette = () => given
  } else if (spec.swatch) {
    const { bg, text, muted, accent, warm } = spec.swatch
    if (![bg, text, muted, accent, warm].every((color) => HEX_COLOR.test(color))) throw new Error(`Theme "${spec.id}" swatches must be #rrggbb`)
    palette = () => paletteFromSwatches(bg, text, muted, accent, warm, spec.category === 'light')
  } else throw new Error(`Theme "${spec.id}" needs a palette or swatches`)
  setPluginPalette(spec.id, () => readableTuiPalette(palette(), spec.category))
  THEME_LABELS[spec.id] = spec.menuLabel ?? spec.label.toUpperCase()
  THEME_DESCRIPTIONS[spec.id] = spec.description ?? `Plugin theme · ${spec.label}`
  const known = THEMES.includes(spec.id)
  const modes = spec.pack ? packModes(spec.pack, spec.category) : spec.menu === 'omz' ? OMZ_MODES : spec.category === 'light' ? LIGHT_MODES : DARK_MODES
  if (!known) {
    modes.push(spec.id)
    THEMES.push(spec.id)
  }
  themesChanged()
  return () => unregisterTuiPluginTheme(spec.id)
}

export function unregisterTuiPluginTheme(id: string): void {
  if (BUILTIN_THEME_IDS.has(id) || !THEMES.includes(id)) return
  setPluginPalette(id, null)
  delete THEME_LABELS[id]
  delete THEME_DESCRIPTIONS[id]
  for (const list of modeLists()) {
    const at = list.indexOf(id)
    if (at >= 0) list.splice(at, 1)
  }
  const empty = THEME_GROUPS.findIndex((group) => group.pack && !group.themes.length)
  if (empty >= 0) THEME_GROUPS.splice(empty, 1)
  THEMES.splice(THEMES.indexOf(id), 1)
  themesChanged()
}
