import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Composer strip readings: what the rest of the workspace is doing, in the status
// line under the composer. Each reading opens a popover with the detail.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'composer-strip',
  title: 'Composer strip readings',
  description: 'Adds sessions running or waiting on you, and the next scheduled run, to the status line under the composer.',
  group: 'Composer',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [],
  commands: [],
  stripItems: [
    { id: 'activity', scope: 'app', label: 'Sessions running or waiting on you', glyph: '●', group: 'location', order: 10 },
    { id: 'next-run', scope: 'app', label: 'Next scheduled run', glyph: '◷', group: 'location', order: 20 },
  ],
} as const satisfies PluginManifest
