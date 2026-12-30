import { readJson } from '@/lib/web/batch'
import type { PluginIdeService } from '../../lib/plugins/openInIde'
async function request<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch('/api/ide', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'IDE request failed')
  return data.result
}
export const webIde: PluginIdeService = {
  read: async (signal) => (await readJson<{ result: Awaited<ReturnType<PluginIdeService['read']>> }>('/api/ide', 'IDE request failed', signal)).result,
  setPreference: (ide) => request({ action: 'set', ide }),
  open: (input) => request({ action: 'open', ...input }),
}
