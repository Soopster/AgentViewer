// The service as a long-lived process offers it: reading also starts following the turns.
import type { PluginProjectsService } from '../plugins/projects'
import { ensureProjectHost, runProjectsTick } from './host'
import { applyProject, readProjectConversation, readProjectDetail, readProjects, readRecentSessions } from './service'

export const nativeProjects: PluginProjectsService = {
  read: () => {
    ensureProjectHost()
    return readProjects()
  },
  detail: readProjectDetail,
  conversation: readProjectConversation,
  recent: readRecentSessions,
  apply: async (operation) => {
    ensureProjectHost()
    const result = await applyProject(operation)
    void runProjectsTick().catch(() => {})
    return result
  },
}
