import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'herdr',
  title: 'Herdr',
  description: 'Inspect live Herdr agents, review their worktrees, and open their Coordinator teams.',
  group: 'Agent operations',
  renderers: ['web', 'tui'],
  enabledByDefault: false,
  stateVersion: 1,
  dashboards: [{ id: 'herdr', title: 'Herdr', glyph: '▤', icon: 'terminal', launcherLabel: 'Open Herdr agents', command: 'herdr', surface: 'herdr' }],
  surfaces: [
    {
      id: 'herdr',
      title: '▤ Herdr',
      pin: null,
      single: true,
      keys: 'capture',
      placements: ['window', 'overlay'],
      windowLabel: 'Herdr agents in a window',
      services: ['session-navigation', 'workspace-navigation'],
    },
  ],
  commands: [
    {
      id: 'herdr',
      label: 'Open Herdr agents',
      category: 'Coordination',
      opens: 'herdr',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      webDashboard: 'herdr',
      keywords: ['terminal', 'pane', 'workspace', 'team'],
    },
  ],
} as const satisfies PluginManifest
