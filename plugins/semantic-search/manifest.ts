import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'semantic-search',
  title: 'Semantic search',
  description: 'Search sessions by meaning with an embeddings endpoint you choose.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [{
    id: 'semantic-search',
    title: '≈ Semantic search',
    pin: null,
    single: true,
    keys: 'capture',
    windowLabel: 'Semantic search in a window',
    placements: ['overlay'],
    services: ['panels'],
    optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
    scrim: true,
  }],
  commands: [{
    id: 'semantic-search',
    label: 'Semantic search across sessions',
    category: 'Session',
    opens: 'semantic-search',
    requires: null,
    scope: 'application',
    renderers: ['web', 'tui'],
    keywords: ['semantic', 'embeddings', 'vector', 'search by meaning', 'find'],
  }],
} as const satisfies PluginManifest
