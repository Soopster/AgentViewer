import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'project-map',
  title: 'Project mapping',
  description: 'Report the sessions under several folders as one named project.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'project-map',
      title: '⇢ Project mapping',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Project mapping in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['session', 'repository', 'session-navigation', 'notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'project-map',
      label: 'Project mapping',
      category: 'Session',
      opens: 'project-map',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['project', 'rename', 'merge projects', 'worktree', 'data'],
    },
  ],
} as const satisfies PluginManifest
