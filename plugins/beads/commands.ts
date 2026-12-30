import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginCommandModule } from '../../lib/plugins/commands'
import { seedFromReply } from './fromReply'
import { seedBead } from './seed'

const identity = (session: { provider?: string; sessionId: string } | null) =>
  session?.provider ? { provider: session.provider, sessionId: session.sessionId } : null

export const commands: PluginCommandModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'beads',
  handlers: {
    // `/beads` opens the panel; `/beads <title>` starts a new issue with it, for review.
    open: ({ services, input, target }) => {
      const title = input?.slash.arguments.trim() ?? ''
      if (title) seedBead({ title, description: '', session: identity(target.session) })
      services.commands!.run('beads')
    },
    fromReply: async ({ services, target, signal }) => {
      const seed = seedFromReply(await services.transcript!.read(signal))
      if (!seed) {
        services.notices?.show('info', 'There is no reply in this conversation to file yet.')
        return
      }
      seedBead({ ...seed, session: identity(target.session) })
      services.commands!.run('beads')
    },
  },
}
