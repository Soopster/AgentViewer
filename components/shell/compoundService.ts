import { readJson } from '@/lib/web/batch'
import type { PluginCompoundService } from '../../lib/plugins/compound'

async function act<T>(body: unknown): Promise<T> {
  const response = await fetch('/api/compound', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const answer = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(answer?.error || `Compound Engineering answered ${response.status}`)
  return answer as T
}
const read = <T>(values: Record<string, string | undefined>, signal?: AbortSignal) =>
  readJson<T>(
    `/api/compound?${new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1]))}`,
    'Compound Engineering could not be read',
    signal,
  )

export const webCompound: PluginCompoundService = {
  read: (cwd, session, signal) => read({ cwd, session }, signal),
  artifact: (cwd, path, signal) => read({ cwd, path }, signal),
  act: (cwd, action) => act({ cwd, action }),
  teamPlan: (cwd, plan) => read({ cwd, team: plan }),
}
