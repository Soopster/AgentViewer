import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'semantic-search',
  title: 'Search all sessions',
  description: 'Full text, hybrid and semantic search across every session.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'semantic-search',
      title: '≈ Search all sessions',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Search in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'semantic-search',
      label: 'Search all sessions (full text, hybrid, semantic)',
      category: 'Session',
      opens: 'semantic-search',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['semantic', 'embeddings', 'vector', 'search by meaning', 'find'],
    },
  ],
} as const satisfies PluginManifest
