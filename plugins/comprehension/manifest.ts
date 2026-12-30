import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Comprehension debt: how much of the code agents wrote a person has actually
// looked at. Viewers report what stays on screen (the editor's viewport, an
// open edit card) through lib/comprehension/sink, which this plugin's
// application module connects to the seen store while it is on; the view ranks
// files by agent lines nobody has read and opens the next one.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'comprehension',
  title: 'Comprehension debt',
  description: "How much of the agents' code a person has actually read, file by file, and the next unread code to look at.",
  renderers: ['web', 'tui'],
  application: { events: ['sessionActivity'], services: [] },
  stateVersion: 1,
  surfaces: [
    {
      id: 'comprehension',
      title: '◐ Comprehension debt',
      pin: null,
      single: true,
      keys: 'window',
      windowLabel: 'Comprehension debt in a window',
      services: ['comprehension'],
      optionalServices: ['session', 'repository', 'open-file', 'notices'],
      placements: ['overlay', 'window'],
    },
  ],
  commands: [
    {
      id: 'open-comprehension',
      label: 'Comprehension debt — agent code nobody has read',
      category: 'View',
      opens: 'comprehension',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['comprehension', 'unread', 'unseen', 'review', 'read', 'understand', 'debt', 'agent code', 'heatmap'],
    },
  ],
} as const satisfies PluginManifest
