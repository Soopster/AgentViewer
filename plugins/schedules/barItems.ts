// Omni bar item: the next schedule to fire, in red when an enabled one last failed.
import { startPoll } from '../../lib/web/poll'
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBarItemModule } from '../../lib/plugins/barItems'
import { nextRunLine, nextScheduledRun } from '../../lib/schedules/describe'
import type { ScheduleListing } from '../../lib/schedules/service'

const POLL_MS = 30_000

/** Enabled schedules whose newest run failed. */
export function failingSchedules(schedules: readonly ScheduleListing[]): ScheduleListing[] {
  return schedules.filter((schedule) => schedule.enabled && [...schedule.recentRuns].sort((a, b) => b.startedAt - a.startedAt)[0]?.outcome === 'failed')
}

export const barItems: PluginBarItemModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'schedules',
  items: {
    'next-run': ({ services }, emit) => {
      const service = services.schedules
      if (!service) return () => {}
      const controller = new AbortController()
      const load = () =>
        service
          .list(controller.signal)
          .then((schedules) => {
            if (controller.signal.aborted) return
            const next = nextScheduledRun(schedules)
            const failed = failingSchedules(schedules)
            if (failed.length) emit({ tone: 'bad', text: `${failed[0]!.name} failed${failed.length > 1 ? ` (+${failed.length - 1})` : ''}` })
            else emit(next ? { text: nextRunLine(next) } : null)
          })
          .catch(() => {
            /* the last reading stays */
          })
      const stop = startPoll(load, POLL_MS)
      return () => {
        controller.abort()
        stop()
      }
    },
  },
}
