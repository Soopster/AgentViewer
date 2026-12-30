// Omni bar item: the running Focus block, its time left and what it has held.
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBarItemModule } from '../../lib/plugins/barItems'
import { focusActive, formatFocusRemaining } from '../../lib/plugins/focusMode'
import { focusController } from './store'

const TICK_MS = 15_000

export const barItems: PluginBarItemModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'focus-mode',
  items: {
    remaining: ({ services }, emit) => {
      const service = services['focus-mode']
      if (!service) return () => {}
      const controller = focusController(service)
      const publish = () => {
        const { state, pendingCount } = controller.getSnapshot()
        emit(state && focusActive(state) ? { text: `focus ${formatFocusRemaining(state.active!)} · ${state.held.length + pendingCount} held` } : null)
      }
      const stop = controller.subscribe(publish)
      const timer = setInterval(publish, TICK_MS)
      publish()
      void controller.refresh()
      return () => {
        stop()
        clearInterval(timer)
      }
    },
  },
}
