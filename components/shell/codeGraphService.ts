import type { CodeGraphService } from '../../lib/plugins/codeGraph'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body.error) throw new Error(body.error || `Code graph request failed (${response.status})`)
  return body.result as T
}
const get = <T>(query: Record<string, string>, signal?: AbortSignal) => request<T>(`/api/code-graph?${new URLSearchParams(query)}`, { signal })

export const webCodeGraph: CodeGraphService = {
  status: (cwd, signal) => get({ cwd, view: 'status' }, signal),
  sync: (cwd, force, signal) =>
    request('/api/code-graph', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cwd, action: 'sync', force }),
      signal,
    }),
  overview: (cwd, signal) => get({ cwd, view: 'overview' }, signal),
  search: (cwd, query, signal, kind) => get({ cwd, view: 'search', query, ...(kind ? { kind } : {}) }, signal),
  report: (cwd, tool, symbol, signal) => get({ cwd, view: 'report', tool, symbol }, signal),
  hotSpots: (cwd, signal, options) => get({ cwd, view: 'hotspots', ...(options?.includeTests ? { tests: '1' } : {}) }, signal),
}
