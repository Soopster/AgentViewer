import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginApplicationModule } from '../../lib/plugins/application'
import { webMultiplayer } from '../../lib/multiplayer/client.web'
import { watchMultiplayer } from '../../lib/multiplayer/watch'

// Web: while the plugin is on, this tab is present on the session it has
// selected, and hears when someone else opens it or comments.
export const webApplication: PluginApplicationModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'multiplayer',
  activate(context) {
    const watch = watchMultiplayer(webMultiplayer, (text) => context.services.notifications?.notice(text))
    const leave = () => {
      void webMultiplayer.heartbeat(null, true).catch(() => [])
    }
    window.addEventListener('pagehide', leave)
    context.defer(() => {
      window.removeEventListener('pagehide', leave)
      void watch.stop()
    })
    return { onSessionActivity: (snapshot) => watch.select(snapshot.selectedKey) }
  },
}
