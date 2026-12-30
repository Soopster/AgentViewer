import type { PluginProjectsService } from '../../../lib/plugins/projects'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
const native = async () => (await import('../../../lib/projects/native')).nativeProjects
const remote = async <T>(url: string, init?: RequestInit) => (await remoteJson<{ result: T }>(url, init)).result
export const tuiProjects: PluginProjectsService = {
  read: async (signal) => (isRemoteAttached() ? remote('/api/projects', { signal }) : (await native()).read(signal)),
  conversation: async (project, thread, signal) =>
    isRemoteAttached()
      ? remote(`/api/projects?${new URLSearchParams({ project, conversation: thread ?? 'coordinator' })}`, { signal })
      : (await native()).conversation(project, thread, signal),
  recent: async (project) => (isRemoteAttached() ? remote(`/api/projects?${new URLSearchParams({ project, recent: '1' })}`) : (await native()).recent(project)),
  detail: async (project, signal) =>
    isRemoteAttached() ? remote(`/api/projects?${new URLSearchParams({ project })}`, { signal }) : (await native()).detail(project, signal),
  apply: async (operation) =>
    isRemoteAttached()
      ? remote('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(operation) })
      : (await native()).apply(operation),
}
