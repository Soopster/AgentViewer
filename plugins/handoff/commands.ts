import type { PluginCommandModule } from '../../lib/plugins/commands'
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'

export const commands: PluginCommandModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'handoff',
  handlers: { switch: ({ services }) => services.commands!.run('switch-provider') },
}
