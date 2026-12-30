import { invalidateSharedJson, sharedJson } from '@/lib/web/poll'
import type { PluginSchedulesService } from '../../lib/plugins/schedules'

export function createWebSchedulesService(fetcher?: typeof fetch): PluginSchedulesService {
  const post = async (payload: Record<string, unknown>) => {
    const response = await (fetcher ?? fetch)('/api/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body?.error || `Schedules answered ${response.status}`)
    if (!fetcher) invalidateSharedJson('/api/schedules')
  }
  return {
    async list(signal) {
      signal?.throwIfAborted()
      const response = fetcher
        ? await fetcher('/api/schedules', { signal }).then(async (response) => ({ ok: response.ok, body: await response.json().catch(() => null) }))
        : await sharedJson('/api/schedules', 1000)
      signal?.throwIfAborted()
      const body = response.body as { schedules?: Awaited<ReturnType<PluginSchedulesService['list']>>; error?: string } | null
      if (!response.ok || !Array.isArray(body?.schedules)) throw new Error(body?.error || 'Failed to load schedules')
      return body.schedules
    },
    setEnabled: (id, enabled) => post({ action: enabled ? 'resume' : 'pause', id }),
    runNow: (id) => post({ action: 'run-now', id }),
    remove: (id) => post({ action: 'delete', id }),
    create: (schedule) => post({ action: 'create', schedule }),
  }
}

export const webSchedules = createWebSchedulesService()
