import type { PluginSpecKitService } from '../../lib/plugins/specKit'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body?.error || `Spec Kit answered ${response.status}`)
  return body as T
}
const url = (values: Record<string, string | undefined>) => `/api/spec-kit?${new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1]))}`

export const webSpecKit: PluginSpecKitService = {
  read: (cwd, session, signal) => request(url({ cwd, session }), { signal }),
  artifact: (cwd, path, signal) => request(url({ cwd, path }), { signal }),
  act: (cwd, action) => request('/api/spec-kit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cwd, action }) }),
  teamPlan: (cwd, feature) => request(url({ cwd, team: feature })),
}
