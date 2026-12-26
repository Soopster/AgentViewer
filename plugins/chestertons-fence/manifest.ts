import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

// Chesterton's Fence: code that defends its own reasons. Before an agent
// removes lines another session wrote recently, its edit is held once and it is
// told why those lines exist (the provenance index's prompt, session and
// model). A revert that lands anyway — warned, or in a mode that asks for no
// approval — becomes an attention note. Spends no model usage.
export const manifest = {
  apiVersion: PLUGIN_API_VERSION,
  id: 'chestertons-fence',
  title: "Chesterton's Fence",
  description: 'Before an agent removes code another session wrote recently, it is shown why that code exists. Reverts that land raise an attention note.',
  renderers: ['web', 'tui'],
  stateVersion: 1,
  surfaces: [],
  commands: [],
  behavior: { hooks: ['permission', 'afterTurn'], order: 60, permissionMode: 'policy' },
} as const satisfies PluginManifest
