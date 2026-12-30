import { pluginService } from '../pluginServices'
import type { SkillsManagerService } from '../../../lib/plugins/skillsManager'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
const native = () => pluginService('skillsManager')
async function request<T>(action: string, cwd: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  if (action === 'scan' || action === 'file') {
    const params = new URLSearchParams({ action, cwd, ...(action === 'file' ? { skillId: String(body.skillId), file: String(body.file) } : {}) })
    return (await remoteJson<{ result: T }>(`/api/skills-manager?${params}`, { signal })).result
  }
  return (
    await remoteJson<{ result: T }>('/api/skills-manager', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, cwd, ...body }),
      signal,
    })
  ).result
}
export const tuiSkillsManager: SkillsManagerService = {
  scan: async (cwd, signal) => (isRemoteAttached() ? request('scan', cwd, {}, signal) : native().scan(cwd, signal)),
  file: async (cwd, skillId, file, signal) =>
    isRemoteAttached() ? request('file', cwd, { skillId, file }, signal) : native().file(cwd, skillId, file, signal),
  preview: async (cwd, input, signal) => (isRemoteAttached() ? request('preview', cwd, { input }, signal) : native().preview(cwd, input, signal)),
  apply: async (cwd, input, signal) => (isRemoteAttached() ? request('apply', cwd, { input }, signal) : native().apply(cwd, input, signal)),
}
