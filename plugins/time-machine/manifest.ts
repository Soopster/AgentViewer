import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

const modes = [
  ['time-machine', 'Time Machine'],
  ['time-machine-session', 'Time Machine: Current session'],
  ['time-machine-compare', 'Time Machine: Compare with now'],
] as const

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'time-machine',
  title: 'Time Machine',
  stateVersion: 1,
  description: 'Replay repository snapshots, compare changes and branch from an earlier moment.',
  renderers: ['web', 'tui'],
  surfaces: modes.map(
    ([id, label], index) =>
      ({
        id,
        title: '↶ ' + label,
        windowTitle: '↶ Time Machine',
        windowLabel: label + ' in a window',
        pin: 'cwd',
        single: false,
        keys: 'window',
        fullScreen: true,
        multiWindow: true,
        placements: index ? (['overlay'] as const) : (['overlay', 'window', 'panel'] as const),
        services: ['repository', 'time-machine'],
        optionalServices: ['session', 'session-navigation', 'composer', 'open-in-ide', 'proof'],
      }) as const,
  ),
  commands: modes.map(
    ([id, label], index) =>
      ({
        id,
        label,
        opens: id,
        category: 'Session',
        requires: index === 1 ? 'session' : 'repository',
        scope: index === 1 ? 'session' : 'repository',
        renderers: ['web', 'tui'],
        keywords: ['history', 'timeline', 'replay', 'checkpoint', 'compare', 'branch'],
      }) as const,
  ),
} as const satisfies PluginManifest
