import { readableThemeCss } from './themeReadability'
/** The themes the host itself ships, so the app always has a look; every other theme is contributed by a plugin (plugins/themes-*). */
export type BuiltinTheme = 'dark' | 'light'

/** Any registered theme id: a built-in or one a plugin/mod registered at runtime. */
export type Theme = string

export type ThemeCategory = 'dark' | 'light'
export type ThemeMeta = {
  category: ThemeCategory
  icon: string
  label: string
  /** The pack's own menu category; without one the theme is under Light or Dark. */ menu?: string
}

const BUILTIN_THEME_META: Record<BuiltinTheme, ThemeMeta> = {
  light: { category: 'light', icon: '☀', label: 'Light' },
  dark: { category: 'dark', icon: '☾', label: 'Dark' },
}

/**
 * The live registry. These containers are mutated in place by `registerTheme`
 * so every importer's reference stays current; read them at call time.
 */
export const THEME_META: Record<Theme, ThemeMeta> = { ...BUILTIN_THEME_META }
export const THEMES: Theme[] = Object.keys(BUILTIN_THEME_META)
/** `pack` is set on the light and the dark half of a pack's own category. */
export type ThemeGroup = { id: string; label: string; category: ThemeCategory; pack?: string; themes: Theme[] }
/** The menu's categories: light, dark, then both halves of each pack that asks for its own. */
export const THEME_GROUPS: ThemeGroup[] = []

const groupId = (category: ThemeCategory, pack?: string) => (pack ? `${pack}:${category}` : category)
export const themeGroupId = (theme: Theme): string => groupId(THEME_META[theme]?.category ?? 'dark', THEME_META[theme]?.menu)

const BUILTIN_IDS: ReadonlySet<string> = new Set(THEMES)
export const THEME_STYLE_ELEMENT_PREFIX = 'brumby-theme-'
const STYLE_ELEMENT_PREFIX = THEME_STYLE_ELEMENT_PREFIX
/** What `css` reads as for a bundled theme in the browser: its rules are in /themes.css (lib/build/strip-theme-payload-loader.cjs). */
export const SERVER_STYLED_THEME_CSS = '@server'

/** The stylesheet text for one theme; the server renders it before first paint and registerTheme writes the same text. */
export function themeStyleText(id: string, css: string, rules?: string, category?: ThemeCategory): string {
  return `[data-theme="${id}"] { ${readableThemeCss(css, category, id)} }${rules ? `\n${rules}` : ''}`
}

let batching = false
let changed = false
/** Sorts the menus and tells listeners once for all the themes `run` registers or removes, not once for each. */
export function batchThemes(run: () => void): void {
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

function themesChanged() {
  if (batching) {
    changed = true
    return
  }
  changed = false
  rebuildThemeGroups()
  notifyThemeListeners()
}

function rebuildThemeGroups() {
  const packs = [...new Set(THEMES.flatMap((theme) => THEME_META[theme].menu ?? []))].sort((a, b) => a.localeCompare(b))
  const groups = [undefined, ...packs]
    .flatMap((pack) =>
      (['light', 'dark'] as const).map((category): ThemeGroup => {
        const id = groupId(category, pack)
        const side = BUILTIN_THEME_META[category].label
        return {
          id,
          category,
          label: pack ? `${pack} ${side}` : side,
          ...(pack ? { pack } : {}),
          themes: THEMES.filter((theme) => themeGroupId(theme) === id).sort(
            (a, b) => THEME_META[a].label.localeCompare(THEME_META[b].label) || a.localeCompare(b),
          ),
        }
      }),
    )
    .filter((group) => !group.pack || group.themes.length)
  THEME_GROUPS.splice(0, THEME_GROUPS.length, ...groups)
  // THEMES follows the menu, so cycling and listing never depend on which plugin registered first.
  THEMES.splice(0, THEMES.length, ...THEME_GROUPS.flatMap((group) => group.themes))
}
rebuildThemeGroups()

export function isKnownTheme(value: unknown): value is Theme {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEME_META, value)
}

export type ThemeRegistration = ThemeMeta & {
  id: string
  /** Declarations for the theme's CSS variables, e.g. `--bg: #101010; --fg: #eee;`. */
  css: string
  /** Further rules for this theme, written out in full. Bundled plugins only: it is refused without `trusted`. */
  rules?: string
  trusted?: boolean
}

const THEME_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,99}$/

/**
 * Registers a theme at runtime. Built-in ids cannot be replaced. The CSS is
 * scoped to `[data-theme="<id>"]` by this function, so a registration cannot
 * restyle anything outside its own theme. Returns an unregister function.
 */
export function registerTheme(theme: ThemeRegistration): () => void {
  if (!THEME_ID_PATTERN.test(theme.id)) throw new Error(`Invalid theme id "${theme.id}"`)
  if (isBuiltinTheme(theme.id)) throw new Error(`Theme "${theme.id}" is built in and cannot be replaced`)
  if (/[{}<>]/.test(theme.css)) throw new Error(`Theme "${theme.id}" css must be bare declarations`)
  if (theme.rules && !theme.trusted) throw new Error(`Theme "${theme.id}": only a bundled plugin may add rules`)
  const known = isKnownTheme(theme.id)
  THEME_META[theme.id] = { category: theme.category, icon: theme.icon, label: theme.label, ...(theme.menu ? { menu: theme.menu } : {}) }
  if (!known) THEMES.push(theme.id)
  if (typeof document !== 'undefined' && theme.css !== SERVER_STYLED_THEME_CSS) {
    const elementId = STYLE_ELEMENT_PREFIX + theme.id
    const style = document.getElementById(elementId) ?? document.createElement('style')
    style.id = elementId
    style.textContent = themeStyleText(theme.id, theme.css, theme.rules, theme.category)
    if (!style.isConnected) document.head.appendChild(style)
  }
  if (theme.id === viewOverride || theme.id === globalTheme()) renderTheme()
  themesChanged()
  return () => unregisterTheme(theme.id)
}

export function unregisterTheme(id: string) {
  if (isBuiltinTheme(id) || !isKnownTheme(id)) return
  delete THEME_META[id]
  THEMES.splice(THEMES.indexOf(id), 1)
  if (typeof document !== 'undefined') {
    document.getElementById(STYLE_ELEMENT_PREFIX + id)?.remove()
    if (document.documentElement.dataset.theme === id) renderTheme()
  }
  themesChanged()
}

function isBuiltinTheme(id: string): boolean {
  return BUILTIN_IDS.has(id)
}

type ThemeListener = () => void
const themeListeners = new Set<ThemeListener>()

export function getCurrentTheme(): Theme {
  if (typeof document === 'undefined') return 'dark'
  const current = document.documentElement.dataset.theme || localStorage.getItem('theme')
  return current && isKnownTheme(current) ? current : 'dark'
}

export function subscribeTheme(listener: ThemeListener): () => void {
  themeListeners.add(listener)
  return () => themeListeners.delete(listener)
}

let viewOverride: Theme | null = null

function globalTheme(): Theme {
  try {
    return localStorage.getItem('theme') || 'dark'
  } catch {
    return 'dark'
  }
}

function renderTheme() {
  if (typeof document === 'undefined') return
  const preferred = viewOverride && isKnownTheme(viewOverride) ? viewOverride : globalTheme()
  const theme = isKnownTheme(preferred) ? preferred : 'dark'
  document.documentElement.dataset.theme = theme
  // Shared rules (colour-scheme, native widgets) key on the category, not on a list of theme names.
  document.documentElement.dataset.themeCategory = THEME_META[theme]?.category ?? 'dark'
}

export function applyViewTheme(id: Theme | null) {
  if (typeof document === 'undefined' || id === viewOverride) return
  viewOverride = id
  renderTheme()
  notifyThemeListeners()
}

export function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return
  localStorage.setItem('theme', theme)
  renderTheme()
  notifyThemeListeners()
}

function notifyThemeListeners() {
  for (const listener of themeListeners) listener()
}
