// Composer strip item: how many project conversations wait on the person. A click opens Projects.
import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBarItemModule } from '../../lib/plugins/barItems'

const POLL_MS = 10_000

export const stripItems: PluginBarItemModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'projects',
  items: {
    waiting: ({ services }, emit) => {
      let stopped = false
      const read = () => {
        if (typeof document !== 'undefined' && document.hidden) return
        void services.projects
          ?.read()
          .then(({ projects }) => {
            const waiting = projects.filter((project) => project.status === 'active' && project.waiting)
            const count = waiting.reduce((sum, project) => sum + project.waiting, 0)
            if (!stopped) emit(count ? { text: `${waiting.length === 1 ? waiting[0]!.name.slice(0, 20) : 'projects'}: ${count} waiting`, tone: 'warn' } : null)
          })
          .catch(() => {
            if (!stopped) emit(null)
          })
      }
      read()
      const timer = setInterval(read, POLL_MS)
      return () => {
        stopped = true
        clearInterval(timer)
      }
    },
  },
}
