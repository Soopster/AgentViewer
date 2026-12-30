import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginApplicationModule } from '../../lib/plugins/application'
import { tuiMultiplayer } from '../../lib/multiplayer/client.tui'
import { watchMultiplayer } from '../../lib/multiplayer/watch'

// TUI: while the plugin is on, this terminal is present on the session it has
// selected, and hears when someone else opens it or comments.
export const tuiApplication: PluginApplicationModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'multiplayer',
  activate(context) {
    const watch = watchMultiplayer(tuiMultiplayer, (text) => context.services.notifications?.notice(text))
    context.defer(() => {
      void watch.stop()
    })
    return { onSessionActivity: (snapshot) => watch.select(snapshot.selectedKey) }
  },
}
