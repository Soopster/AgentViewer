import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'did-you-know',
  title: 'Did you know?',
  description: 'Discover project facts from the selected session, with links to the evidence.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'did-you-know',
      title: '✦ Did you know?',
      pin: 'session',
      single: true,
      keys: 'window',
      placements: ['overlay', 'panel', 'window'],
      windowLabel: 'Did you know? in a window',
      summary: 'Discover facts from the selected session.',
      services: ['session', 'session-navigation'],
    },
  ],
  commands: [
    {
      id: 'did-you-know',
      label: 'Did you know? Project facts',
      category: 'Session',
      opens: 'did-you-know',
      requires: 'session',
      scope: 'session',
      renderers: ['web', 'tui'],
      keywords: ['facts', 'project', 'insights', 'discover', 'evidence'],
    },
    {
      id: 'did-you-know-panel',
      label: 'Did you know? Open in side panel',
      category: 'Session',
      opens: 'did-you-know',
      requires: 'session',
      scope: 'session',
      renderers: ['web', 'tui'],
      placement: 'panel',
      keywords: ['facts', 'project', 'panel'],
    },
  ],
} as const satisfies PluginManifest
