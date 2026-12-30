import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Checkpoints & review: the snapshot every agent turn took of the working tree,
// what changed since any of them, restoring files, and the working diff as
// rejectable hunks with commit and PR. Snapshots stay in lib/checkpoints.ts;
// both renderers reach them through the `checkpoints` service.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'checkpoints',
  title: 'Checkpoints & review',
  description: "Every agent turn's working-tree snapshot, restore, and the working diff as rejectable hunks.",
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'checkpoints',
      title: '⟲ Checkpoints',
      // Checkpoints are the repository's, not a session's: one view of them.
      pin: null,
      single: true,
      keys: 'window',
      placements: ['overlay', 'window'],
      windowLabel: 'Checkpoints & review in a window',
      services: ['repository', 'checkpoints'],
      // With Second Opinion on, its findings are shown on the turns and lines they are about.
      optionalServices: ['notices', 'file-history', 'session', 'second-opinion'],
    },
  ],
  commands: [
    {
      id: 'checkpoints',
      label: 'Checkpoints & review',
      category: 'Session',
      opens: 'checkpoints',
      requires: 'repository',
      scope: 'repository',
      renderers: ['web', 'tui'],
      tuiKey: { name: 'u', shift: true },
      tuiKeyLabel: '⇧U',
      sessionMenu: true,
      keywords: ['checkpoint', 'snapshot', 'restore', 'undo', 'turn', 'review', 'hunk', 'commit'],
    },
  ],
} as const satisfies PluginManifest
