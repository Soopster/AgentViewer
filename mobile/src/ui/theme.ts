import { useColorScheme } from 'nitro-ui-renderer'
import { createContext, useContext } from 'react'
import { useSettings } from '../state/settings'
import { PACK_PALETTES, VIEW_PALETTES } from './palettes'

const dark = {
  screen: '#0c0c0e', card: '#19191d', raised: '#232328', border: '#36363d',
  text: '#f3f3f5', muted: '#a2a1ab', faint: '#6d6c76', accent: '#8ba6ff', primary: '#2f62ea', onPrimary: '#ffffff',
  user: '#26262b', good: '#4ccf94', warn: '#f0a35a', bad: '#ff7b76', dim: '#000000a6',
}
const light: typeof dark = {
  screen: '#fbfbfb', card: '#f3f3f4', raised: '#e9e9ec', border: '#d9d9de',
  text: '#202024', muted: '#696871', faint: '#aeadb5', accent: '#2450d2', primary: '#265ee6', onPrimary: '#ffffff',
  user: '#eeeef0', good: '#13774a', warn: '#ab4f15', bad: '#bf2626', dim: '#00000040',
}
export type Theme = typeof dark
export type ThemeFamily = { id: string; label: string; light: Theme; dark: Theme }

export const THEMES: readonly ThemeFamily[] = [{ id: 'brumby', label: 'Brumby', light, dark }, ...PACK_PALETTES]

/** A theme that is no longer shipped falls back to Brumby's own. */
export const themeFamily = (id: string): ThemeFamily => THEMES.find(theme => theme.id === id) ?? THEMES[0]!

/** The colours a transcript view brings with it, when this app has them. */
export function viewPalette(id: string | null): { scheme: 'light' | 'dark'; theme: Theme } | null {
  for (const family of PACK_PALETTES) {
    if (family.lightId === id) return { scheme: 'light', theme: family.light }
    if (family.darkId === id) return { scheme: 'dark', theme: family.dark }
  }
  const canvas = VIEW_PALETTES.find(held => held.id === id)
  return canvas ? { scheme: canvas.scheme, theme: canvas.theme } : null
}

/** Set around a conversation whose view has its own colours. */
export const ViewTheme = createContext<Theme | null>(null)

export function useTheme(): Theme {
  const view = useContext(ViewTheme)
  const { lightTheme, darkTheme } = useSettings()
  const scheme = useColorScheme()
  if (view) return view
  return scheme === 'dark' ? themeFamily(darkTheme).dark : themeFamily(lightTheme).light
}
