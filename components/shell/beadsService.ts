import { readJson } from '@/lib/web/batch'
import type { PluginBeadsService } from '../../lib/plugins/beads'
async function request<T>(cwd: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/beads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cwd, ...body }),
    signal,
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error || 'Beads request failed')
  return value.result
}
export const webBeads: PluginBeadsService = {
  read: async (cwd, signal) =>
    (await readJson<{ result: Awaited<ReturnType<PluginBeadsService['read']>> }>(`/api/beads?${new URLSearchParams({ cwd })}`, 'Beads request failed', signal))
      .result,
  apply: (cwd, operation, signal) => request(cwd, { action: 'apply', operation }, signal),
  dispatch: (cwd, id, provider) => request(cwd, { action: 'dispatch', id, provider }),
  coordinate: (cwd, id, provider, session) => request(cwd, { action: 'coordinate', id, provider, session }),
  distill: (cwd, id, name) => request(cwd, { action: 'distill', id, name }),
  checkGates: (cwd) => request(cwd, { action: 'gates' }),
}
