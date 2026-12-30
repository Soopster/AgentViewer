import { pluginService } from '../pluginServices'
import type { InstructionsManagerService } from '../../../lib/plugins/instructionsManager'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
const native = () => pluginService('instructionsManager')
async function remote<T>(cwd: string, operation?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await remoteJson<{ result: T }>(
    operation ? '/api/instructions-manager' : `/api/instructions-manager?${new URLSearchParams({ cwd })}`,
    operation ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, ...operation }), signal } : { signal },
  )
  return response.result
}
export const tuiInstructionsManager: InstructionsManagerService = {
  scan: async (cwd, signal) => (isRemoteAttached() ? remote(cwd, undefined, signal) : native().scan(cwd, signal)),
  read: async (cwd, path, signal) =>
    isRemoteAttached()
      ? remoteJson<{ result: Awaited<ReturnType<InstructionsManagerService['read']>> }>(`/api/instructions-manager?${new URLSearchParams({ cwd, path })}`, {
          signal,
        }).then((value) => value.result)
      : native().read(cwd, path, signal),
  preview: async (cwd, change, signal) => (isRemoteAttached() ? remote(cwd, { action: 'preview', change }, signal) : native().preview(cwd, change, signal)),
  apply: async (cwd, requestId, previewHash, change, replace, signal) =>
    isRemoteAttached()
      ? remote(cwd, { action: 'apply', requestId, previewHash, change, replace }, signal)
      : native().apply(cwd, requestId, previewHash, change, replace, signal),
}
