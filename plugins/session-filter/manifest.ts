import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'session-filter',
  title: 'Find sessions',
  description: 'Filter every session by agent, project, prompts, status, label or pull request.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'session-filter',
      title: '⌕ Find sessions',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Find sessions in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'session-filter',
      label: 'Find sessions',
      category: 'Session',
      opens: 'session-filter',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['filter', 'search', 'sessions', 'status', 'label', 'unclean', 'stale'],
    },
  ],
} as const satisfies PluginManifest
