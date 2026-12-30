import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'model-runs',
  title: 'Multi-model runs',
  description: 'Compare one prompt across isolated Git worktrees and stage a reviewed result.',
  group: 'Agents & coordination',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'model-runs',
      title: 'Multi-model runs',
      pin: 'cwd',
      single: true,
      keys: 'window',
      placements: ['overlay', 'window'],
      windowLabel: 'Multi-model runs in a window',
      services: ['repository', 'model-runs'],
      optionalServices: ['session-navigation'],
    },
  ],
  commands: [
    {
      id: 'model-runs',
      label: 'Multi-model runs — compare models',
      category: 'Session',
      opens: 'model-runs',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      sessionMenu: true,
      keywords: ['compare', 'models', 'worktrees', 'parallel', 'race'],
    },
  ],
} as const satisfies PluginManifest
