import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'browser',
  title: 'Browser',
  description: 'Browse URLs or share an interactive local Chrome tab with an agent.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      // `browser` is the side-panel kind both hosts and saved layouts already use.
      id: 'browser',
      title: '◍ Browser',
      pin: null,
      single: false,
      // The address field takes typing; Escape and ⌃B stay the host's.
      keys: 'field',
      placements: ['window', 'panel'],
      windowLabel: 'Browser in a window',
      windowTitle: '◍ Browser',
      summary: 'Open a local app or URL.',
      shortcut: 'B',
      multiWindow: true,
      services: [],
      optionalServices: ['browser-location', 'composer'],
    },
  ],
  commands: [],
} as const satisfies PluginManifest
