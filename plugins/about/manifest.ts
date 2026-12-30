import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'about',
  title: 'About',
  description: 'The running version, commit and data location.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'about',
      title: 'ⓘ About',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'About in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'about',
      label: 'About Brumby',
      category: 'View',
      opens: 'about',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['about', 'version', 'commit', 'build'],
    },
  ],
} as const satisfies PluginManifest
