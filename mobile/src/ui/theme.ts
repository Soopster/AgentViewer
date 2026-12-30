import { useColorScheme } from 'nitro-ui-renderer'
import { createContext, useContext } from 'react'
import { useSettings } from '../state/settings'
import { useDisplay } from '../state/display'
import { dark, light, unpackTheme, type Theme } from './brumby'
import { THEME_PACKS } from './palettes'

export type { Theme }
export type Scheme = 'light' | 'dark'
export type ThemeChoice = { id: string; label: string; scheme: Scheme; pack: string; swatches: readonly string[]; theme: Theme }

const choice = (id: string, label: string, scheme: Scheme, pack: string, theme: () => Theme, given?: string): ThemeChoice => {
  let held: Theme | undefined
  return {
    id,
    label,
    scheme,
    pack,
    // Three hundred are listed and a few are ever drawn.
    get theme() {
      return (held ??= theme())
    },
    get swatches() {
      return given ? given.split(' ').map((color) => `#${color}`) : [this.theme.accent, this.theme.good, this.theme.warn, this.theme.bad, this.theme.raised]
    },
  }
}
const OWN: Record<Scheme, ThemeChoice> = {
  light: choice('brumby', 'Brumby', 'light', 'Brumby', () => light),
  dark: choice('brumby', 'Brumby', 'dark', 'Brumby', () => dark),
}
const PACKED = THEME_PACKS.flatMap((pack) =>
  pack.themes.map(([id, label, scheme, colors, given]) =>
    choice(id, label, scheme === 'dark' ? 'dark' : 'light', pack.label, () => unpackTheme(scheme, colors), given),
  ),
)
const byId = new Map(PACKED.map((held) => [held.id, held]))

/** Every theme Brumby ships for one scheme, its own first. */
export const themesFor = (scheme: Scheme): ThemeChoice[] => [OWN[scheme], ...PACKED.filter((held) => held.scheme === scheme)]

/** A theme that is no longer shipped falls back to Brumby's own. */
export function chosenTheme(id: string, scheme: Scheme): ThemeChoice {
  const held = byId.get(id)
  return held?.scheme === scheme ? held : OWN[scheme]
}

/** The colours a transcript view brings with it, when this app has them. */
export const viewPalette = (id: string | null): ThemeChoice | null => (id && byId.get(id)) || null

const stronger = new WeakMap<Theme, Theme>()
/** With Increase Contrast on, quiet text is no quieter than the rest and edges can be seen. */
function strong(theme: Theme): Theme {
  let held = stronger.get(theme)
  if (!held) {
    held = { ...theme, muted: theme.text, faint: theme.muted, border: theme.muted }
    stronger.set(theme, held)
  }
  return held
}

/** Set around a conversation whose view has its own colours. */
export const ViewTheme = createContext<Theme | null>(null)

export function useTheme(): Theme {
  const view = useContext(ViewTheme)
  const { contrast } = useDisplay()
  const { lightTheme, darkTheme } = useSettings()
  const scheme = useColorScheme()
  const theme = view ?? (scheme === 'dark' ? chosenTheme(darkTheme, 'dark') : chosenTheme(lightTheme, 'light')).theme
  return contrast ? strong(theme) : theme
}
