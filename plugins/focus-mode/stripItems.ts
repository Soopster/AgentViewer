// Composer strip item: the Focus block countdown, with a popover of what the block holds.
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBarItemModule } from '../../lib/plugins/barItems'
import { focusActive, formatFocusRemaining } from '../../lib/plugins/focusMode'
import { focusController } from './store'

const TICK_MS = 15_000

export const stripItems: PluginBarItemModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'focus-mode',
  items: {
    remaining: ({ services }, emit) => {
      const service = services['focus-mode']
      if (!service) return () => {}
      const controller = focusController(service)
      const publish = () => {
        const { state, pendingCount } = controller.getSnapshot()
        if (!state || !focusActive(state)) {
          emit(null)
          return
        }
        const left = formatFocusRemaining(state.active!)
        const held = state.held.length + pendingCount
        emit({
          text: `focus ${left} · ${held} held`,
          popover: {
            title: 'Focus',
            rows: [
              { label: 'Time left', value: left, tone: 'good' },
              { label: 'Held', value: `${held} notification${held === 1 ? '' : 's'}`, tone: held ? 'warn' : 'dim' },
            ],
            footer: 'Approvals and questions still come through',
          },
        })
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
