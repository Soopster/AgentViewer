import type { ProjectMemoryService } from '../../../lib/plugins/projectMemory'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
// Loaded on first use: the domain brings zod and yaml, which nothing needs at boot.
const native = async () => (await import('../../../lib/project-memory/service')).nativeProjectMemory
export const tuiProjectMemory: ProjectMemoryService = {
  read: async (cwd, signal) => isRemoteAttached() ? (await remoteJson<{ result: Awaited<ReturnType<ProjectMemoryService['read']>> }>(`/api/project-memory?${new URLSearchParams({ cwd })}`, { signal })).result : (await native()).read(cwd, signal),
  mutate: async (cwd, requestId, operation, signal) => isRemoteAttached() ? (await remoteJson<{ result: Awaited<ReturnType<ProjectMemoryService['read']>> }>('/api/project-memory', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, requestId, operation }), signal })).result : (await native()).mutate(cwd, requestId, operation, signal),
}
