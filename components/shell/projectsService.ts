import type { PluginProjectsService } from '../../lib/plugins/projects'
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error || 'Projects request failed')
  return value.result
}
export const webProjects: PluginProjectsService = {
  read: signal => request('/api/projects', { signal }),
  detail: (project, signal) => request(`/api/projects?${new URLSearchParams({ project })}`, { signal }),
  conversation: (project, thread, signal) => request(`/api/projects?${new URLSearchParams({ project, conversation: thread ?? 'coordinator' })}`, { signal }),
  recent: project => request(`/api/projects?${new URLSearchParams({ project, recent: '1' })}`),
  apply: operation => request('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(operation) }),
}

/** Sends a file from this browser, and answers what to tell the person. */
export const uploadProjectFile = (project: string, file: File, replace: boolean): Promise<{ message: string }> =>
  request(`/api/projects?${new URLSearchParams({ project, file: file.name, ...(replace ? { replace: '1' } : {}) })}`, { method: 'PUT', body: file })
export const projectFileUrl = (project: string, name: string) => `/api/projects?${new URLSearchParams({ project, file: name })}`
