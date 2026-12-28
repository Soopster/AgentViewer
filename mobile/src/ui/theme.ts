import { useColorScheme } from 'nitro-ui-renderer'

const dark = {
  screen: '#0b0d14', card: '#151926', raised: '#1e2436', border: '#2a3147',
  text: '#dde3f5', muted: '#98a1bd', accent: '#8b80f0', onAccent: '#0b0d14',
  user: '#262447', good: '#2dd4a0', warn: '#eaaa40', bad: '#ff6b6b',
}
const light: typeof dark = {
  screen: '#f7f8fc', card: '#ffffff', raised: '#eceff8', border: '#d5dae8',
  text: '#181c2a', muted: '#59627c', accent: '#5548c8', onAccent: '#ffffff',
  user: '#e6e3fb', good: '#0b7a58', warn: '#8a5a00', bad: '#c02626',
}
export type Theme = typeof dark

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light
}
