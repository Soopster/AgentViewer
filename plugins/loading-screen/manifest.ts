import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'loading-screen',
  title: 'Loading screen',
  description: 'Shows an animated loading screen when the terminal workspace opens.',
  group: 'Interface',
  renderers: ['tui'],
  stateVersion: 1,
  tuiStartupScreen: true,
  surfaces: [],
  commands: [],
} as const satisfies PluginManifest
