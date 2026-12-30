import { PLUGIN_MANIFESTS } from './plugins/catalog'
import { themeStyleText } from './themes'

type BundledTheme = { id: string; category: 'dark' | 'light'; css?: string; rules?: string }

// Theme packs (plugins/themes-*) are data: the server turns them into one stylesheet so a
// saved theme paints on the first frame, before any plugin code has run.
export const BUNDLED_THEMES = PLUGIN_MANIFESTS.flatMap((manifest) => ('themes' in manifest ? manifest.themes : []) as readonly BundledTheme[]).filter(
  (theme) => theme.css,
)

export const bundledThemeStylesheet = () => BUNDLED_THEMES.map((theme) => themeStyleText(theme.id, theme.css!, theme.rules, theme.category)).join('\n')
