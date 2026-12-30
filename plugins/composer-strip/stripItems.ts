// The strip readings' sources: sessions from the shell's app snapshot, schedules from the schedules service.
import { startPoll } from '../../lib/web/poll'
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBarItemModule } from '../../lib/plugins/barItems'
import { modAppStore } from '../../lib/plugins/modApp'
import { activityReading, nextRunReading } from './model'

const POLL_MS = 30_000

export const stripItems: PluginBarItemModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'composer-strip',
  items: {
    activity: (_context, emit) => {
      const publish = () => emit(activityReading(modAppStore.getSnapshot()))
      const stop = modAppStore.subscribe(publish)
      publish()
      return stop
    },
    'next-run': ({ services }, emit) => {
      const service = services.schedules
      if (!service) return () => {}
      const controller = new AbortController()
      const load = () =>
        service
          .list(controller.signal)
          .then((schedules) => {
            if (!controller.signal.aborted) emit(nextRunReading(schedules))
          })
          .catch(() => {
            /* the last reading stays */
          })
      // The countdown is read from the next time the list loads: a minute-level cadence is all a strip should cost.
      const stop = startPoll(load, POLL_MS)
      return () => {
        controller.abort()
        stop()
      }
    },
  },
}
