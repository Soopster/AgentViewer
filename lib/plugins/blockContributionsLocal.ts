// The TUI transcript worker uses the blocks declared by shipped and user mods.
// Idempotent; call once at worker boot.
import { localPluginDiscovery, subscribeLocalPluginReload } from './localPlugins'
import { subscribePluginEnablement } from './enablement'
import { syncBlocksFrom } from './blockContributions'

let installed = false
const sync = () => syncBlocksFrom(localPluginDiscovery().plugins.map((plugin) => plugin.manifest))

export function installLocalPluginBlocks(): void {
  if (installed) return
  installed = true
  subscribeLocalPluginReload(sync)
  subscribePluginEnablement(sync)
  sync()
}
