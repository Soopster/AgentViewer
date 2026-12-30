import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginCommandModule } from '../../lib/plugins/commands'
import { seedProjects } from './seed'

export const commands: PluginCommandModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'projects',
  handlers: {
    open: ({ services, input }) => {
      const message = input?.slash.arguments.trim()
      if (message) seedProjects({ message })
      services.commands!.run('projects')
    },
    fromSession: ({ services }) => {
      seedProjects({ fromSession: true })
      services.commands!.run('projects')
    },
  },
}
