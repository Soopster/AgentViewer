import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'session-trash',
  title: 'Session trash',
  description: 'Hide sessions from lists and reports, restore them, or delete them for good.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'session-trash',
      title: '♲ Session trash',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Session trash in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'session-trash',
      label: 'Session trash',
      category: 'Session',
      opens: 'session-trash',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['trash', 'delete', 'prune', 'restore', 'hide session'],
    },
  ],
} as const satisfies PluginManifest
