import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Cost of code: what each file in a repository cost to produce, how much of
// that spend is still in the code, and how much went on lines thrown away —
// per file, directory and model. Joins message usage to line provenance; no
// model calls. The report is a host service (`line-cost`): the TUI reads in
// process, the Web through /api/line-cost.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'line-cost',
  title: 'Cost of code',
  description: 'What each file cost the agents to write, how much of that is still in the code, and which model wrote it.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [
    {
      id: 'line-cost',
      title: '$ Cost of code',
      pin: null,
      single: true,
      keys: 'window',
      windowLabel: 'Cost of code in a window',
      services: ['line-cost'],
      optionalServices: ['session', 'repository', 'open-file', 'notices'],
      placements: ['overlay', 'window'],
    },
  ],
  commands: [
    {
      id: 'open-line-cost',
      label: 'Cost of code — spend per file and model',
      category: 'View',
      opens: 'line-cost',
      requires: null,
      scope: 'application',
      renderers: ['web', 'tui'],
      keywords: ['cost', 'spend', 'tokens', 'dollars', 'price', 'budget', 'per line', 'per file', 'model', 'waste', 'rewrites', 'provenance'],
    },
  ],
} as const satisfies PluginManifest
