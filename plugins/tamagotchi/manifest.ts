import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'tamagotchi',
  title: 'Tamagotchi',
  description: 'Raise a desk companion that grows with conversations and celebrates passing checks.',
  renderers: ['web', 'tui'],
  enabledByDefault: false,
  stateVersion: 1,
  behavior: { hooks: ['afterTurn', 'runtimeEvent'] },
  widgets: [{ id: 'companion', slot: 'composer-status', order: 30 }],
  surfaces: [
    {
      id: 'tamagotchi',
      title: '◇ Tamagotchi',
      pin: null,
      single: true,
      keys: 'window',
      placements: ['overlay', 'window'],
      windowLabel: 'Tamagotchi in a window',
      services: [],
    },
  ],
  commands: [
    {
      id: 'tamagotchi',
      label: 'Tamagotchi',
      category: 'View',
      opens: 'tamagotchi',
      scope: 'application',
      requires: null,
      renderers: ['web', 'tui'],
      keywords: ['pet', 'companion', 'hatch', 'feed', 'play'],
    },
  ],
} as const satisfies PluginManifest
