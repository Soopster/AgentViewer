import { pluginService } from '../pluginServices'
import type { ProjectMemoryService } from '../../../lib/plugins/projectMemory'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
const native = () => pluginService('projectMemory')
export const tuiProjectMemory: ProjectMemoryService = {
  read: async (cwd, signal) =>
    isRemoteAttached()
      ? (await remoteJson<{ result: Awaited<ReturnType<ProjectMemoryService['read']>> }>(`/api/project-memory?${new URLSearchParams({ cwd })}`, { signal }))
          .result
      : native().read(cwd, signal),
  mutate: async (cwd, requestId, operation, signal) =>
    isRemoteAttached()
      ? (
          await remoteJson<{ result: Awaited<ReturnType<ProjectMemoryService['read']>> }>('/api/project-memory', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ cwd, requestId, operation }),
            signal,
          })
        ).result
      : native().mutate(cwd, requestId, operation, signal),
}
