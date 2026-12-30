import type { HerdrService } from '../../lib/herdr/types'

export function createHerdrHttpService(fetcher: typeof fetch = (...args) => fetch(...args), base = ''): HerdrService {
  async function post<T>(request: object, signal?: AbortSignal): Promise<T> {
    const response = await fetcher(`${base}/api/plugins/herdr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
      cache: 'no-store',
    })
    const payload = await response.json().catch(() => null)
    if (!payload) throw new Error('The local Brumby daemon does not expose the Herdr plugin. Restart it with this version.')
    if (!response.ok) throw new Error(payload.error || `Herdr request failed (${response.status}).`)
    return payload.data
  }
  return {
    sessions: (signal) => post({ action: 'sessions' }, signal),
    agents: (endpoint, signal) => post({ action: 'agents', endpoint }, signal),
    repository: (target, signal) => post<string | null>({ action: 'repository', target }, signal).then((cwd) => cwd ?? undefined),
    detail: (target, signal) => post({ action: 'detail', target }, signal),
    preview: (target, signal) => post({ action: 'preview', target }, signal),
    focus: (target) => post({ action: 'focus', target }),
    launch: (launch) => post({ action: 'launch', launch }),
  }
}
