import { readJson } from '@/lib/web/batch'
import type { PluginProjectsService } from '../../lib/plugins/projects'
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error || 'Projects request failed')
  return value.result
}
const read = async <T>(query: Record<string, string>, signal?: AbortSignal): Promise<T> =>
  (await readJson<{ result: T }>(`/api/projects${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`, 'Projects request failed', signal)).result
export const webProjects: PluginProjectsService = {
  read: (signal) => read({}, signal),
  detail: (project, signal) => read({ project }, signal),
  conversation: (project, thread, signal) => read({ project, conversation: thread ?? 'coordinator' }, signal),
  recent: (project) => read({ project, recent: '1' }),
  apply: (operation) => request('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(operation) }),
}

/** Sends a file from this browser, and answers what to tell the person. */
export const uploadProjectFile = (project: string, file: File, replace: boolean): Promise<{ message: string }> =>
  request(`/api/projects?${new URLSearchParams({ project, file: file.name, ...(replace ? { replace: '1' } : {}) })}`, { method: 'PUT', body: file })
export const projectFileUrl = (project: string, name: string) => `/api/projects?${new URLSearchParams({ project, file: name })}`
