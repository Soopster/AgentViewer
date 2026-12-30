import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'friction-issues',
  title: 'Friction issues',
  description: 'Recurring friction across sessions, filed as GitHub issues once.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'friction-issues',
      title: '⚑ Friction to issues',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Friction issues in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'friction-issues',
      label: 'File recurring friction as GitHub issues',
      category: 'Session',
      opens: 'friction-issues',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['friction', 'issue', 'github', 'failures', 'corrections'],
    },
  ],
} as const satisfies PluginManifest
