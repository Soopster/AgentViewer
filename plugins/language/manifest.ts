import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'language',
  title: 'Report language',
  description: 'Show reports and list panels in one of eight languages.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'language',
      title: 'Aあ Language',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Language in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'language',
      label: 'Report language',
      category: 'Session',
      opens: 'language',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['language', 'translate', 'locale', 'español', 'français', '日本語', '中文'],
    },
  ],
} as const satisfies PluginManifest
