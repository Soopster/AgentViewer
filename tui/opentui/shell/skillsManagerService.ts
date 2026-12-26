import type { SkillsManagerService } from '../../../lib/plugins/skillsManager'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
// Loaded on first use: the domain brings zod and yaml, which nothing needs at boot.
const native = async () => (await import('../../../lib/skills-manager/service')).nativeSkillsManager
async function request<T>(action: string, cwd: string, body: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  if (action === 'scan' || action === 'file') {
    const params = new URLSearchParams({ action, cwd, ...(action === 'file' ? { skillId: String(body.skillId), file: String(body.file) } : {}) })
    return (await remoteJson<{ result: T }>(`/api/skills-manager?${params}`, { signal })).result
  }
  return (await remoteJson<{ result: T }>('/api/skills-manager', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, cwd, ...body }), signal })).result
}
export const tuiSkillsManager: SkillsManagerService = {
  scan: async (cwd, signal) => isRemoteAttached() ? request('scan', cwd, {}, signal) : (await native()).scan(cwd, signal),
  file: async (cwd, skillId, file, signal) => isRemoteAttached() ? request('file', cwd, { skillId, file }, signal) : (await native()).file(cwd, skillId, file, signal),
  preview: async (cwd, input, signal) => isRemoteAttached() ? request('preview', cwd, { input }, signal) : (await native()).preview(cwd, input, signal),
  apply: async (cwd, input, signal) => isRemoteAttached() ? request('apply', cwd, { input }, signal) : (await native()).apply(cwd, input, signal),
}
