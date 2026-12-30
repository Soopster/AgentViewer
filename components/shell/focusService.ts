import { invalidateSharedJson, sharedJson } from '@/lib/web/poll'
import type { FocusService } from '../../lib/plugins/focusMode'
async function request<T>(method: 'GET' | 'POST', body?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  const response =
    method === 'GET'
      ? await sharedJson('/api/focus', 1000)
      : await fetch('/api/focus', { method, signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (response) => ({
          ok: response.ok,
          body: await response.json(),
        }))
  signal?.throwIfAborted()
  const data = response.body as { result: T; error?: string } | null
  if (!response.ok || !data) throw new Error(data?.error || 'Focus request failed')
  if (method === 'POST') invalidateSharedJson('/api/focus')
  return data.result
}
export const webFocus: FocusService = {
  read: (signal) => request('GET', undefined, signal),
  start: (minutes) => request('POST', { action: 'start', minutes }),
  end: () => request('POST', { action: 'end' }),
  hold: (items) => request('POST', { action: 'hold', items }),
  clearDigest: () => request('POST', { action: 'clear-digest' }),
}
