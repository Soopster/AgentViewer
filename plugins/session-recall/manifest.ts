import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'session-recall',
  title: 'Session recall',
  description: 'Lessons extracted from past sessions, reviewed and packed into a task brief.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'session-recall',
      title: '↺ Recall',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Session recall in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'session-recall',
      label: 'Recall lessons from past sessions',
      category: 'Session',
      opens: 'session-recall',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['recall', 'lessons', 'brief', 'memory', 'knowledge'],
    },
  ],
} as const satisfies PluginManifest
