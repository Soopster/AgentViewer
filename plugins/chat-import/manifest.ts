import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'chat-import',
  title: 'Chat import',
  description: 'Import Claude.ai and ChatGPT data exports and search them.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'chat-import',
      title: '⇩ Imported chats',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Chat import in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'chat-import',
      label: 'Import and search Claude.ai / ChatGPT chats',
      category: 'Session',
      opens: 'chat-import',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['import', 'claude.ai', 'chatgpt', 'export', 'conversations'],
    },
  ],
} as const satisfies PluginManifest
