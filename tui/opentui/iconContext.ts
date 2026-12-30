import { createContext, useContext } from 'react'
import type { ViewIconSet } from '../viewSpec'
import { tuiFileIcon, tuiGitStatusIcon, tuiGlyph, tuiLeadingGlyph, tuiIcon, tuiTreeMarker, type NERD_FONT_ICONS, type TuiIconName } from './icons'

export const TuiIconSetContext = createContext<ViewIconSet>('standard')
export const TuiPopupIconSetContext = createContext<ViewIconSet>('standard')

/** Current icon set for shared controls and plugin content. */
export function useTuiIconSet(): ViewIconSet {
  return useContext(TuiIconSetContext)
}

export function useTuiPopupIconSet(): ViewIconSet {
  return useContext(TuiPopupIconSetContext)
}

export function useTuiPopupTitle(label: string, icon: keyof typeof NERD_FONT_ICONS): string {
  const glyph = tuiIcon(useTuiPopupIconSet(), icon, '')
  return glyph ? ` ${glyph} ${label} ` : ` ${label} `
}

/**
 * The current icon set's drawing helpers, bound once: what a surface uses for its tree
 * markers, file icons, status glyphs and named icons. Standard returns the original glyphs,
 * so a surface converted to this draws exactly as before until a Nerd Font set is chosen.
 */
export type TuiIcons = {
  set: ViewIconSet
  nerd: boolean
  /** A Standard glyph in the current set (`g('▼')`). */
  g: (glyph: string) => string
  icon: (name: TuiIconName, fallback: string) => string
  tree: (open: boolean) => string
  /** A file or folder icon followed by a space, or `''` in Standard. */
  file: (name: string, kind?: 'file' | 'dir', open?: boolean) => string
  status: (letter: string) => string
  /** A plain-text row's leading status glyph converted (`  ✓ name` → its icon). */
  lead: (line: string) => string
}
const iconsCache = new Map<ViewIconSet, TuiIcons>()
export function tuiIcons(set: ViewIconSet): TuiIcons {
  let icons = iconsCache.get(set)
  if (!icons)
    iconsCache.set(
      set,
      (icons = {
        set,
        nerd: set !== 'standard',
        g: (glyph) => tuiGlyph(set, glyph),
        icon: (name, fallback) => tuiIcon(set, name, fallback),
        tree: (open) => tuiTreeMarker(set, open),
        file: (name, kind = 'file', open = false) => {
          const glyph = tuiFileIcon(set, name, kind, open)
          return glyph ? `${glyph} ` : ''
        },
        status: (letter) => tuiGitStatusIcon(set, letter),
        lead: (line) => tuiLeadingGlyph(set, line),
      }),
    )
  return icons
}
/** The icon helpers for the surface's own icon set (popups and plugin views get the popup set). */
export function useTuiIcons(): TuiIcons {
  return tuiIcons(useTuiIconSet())
}
