import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'archive-sync',
  title: 'Machine sync',
  description: 'Include other machines’ sessions in the reports through a shared folder.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'archive-sync',
      title: '⇄ Machine sync',
      pin: null,
      single: true,
      keys: 'capture',
      windowLabel: 'Machine sync in a window',
      placements: ['overlay'],
      services: ['panels'],
      optionalServices: ['notices'],
      scrim: true,
    },
  ],
  commands: [
    {
      id: 'archive-sync',
      label: 'Sync reports across machines',
      category: 'Session',
      opens: 'archive-sync',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['sync', 'machines', 'multi-machine', 'replica'],
    },
  ],
} as const satisfies PluginManifest
