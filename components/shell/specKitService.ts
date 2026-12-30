import { readJson } from '@/lib/web/batch'
import type { PluginSpecKitService } from '../../lib/plugins/specKit'

async function act<T>(body: unknown): Promise<T> {
  const response = await fetch('/api/spec-kit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const answer = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(answer?.error || `Spec Kit answered ${response.status}`)
  return answer as T
}
const read = <T>(values: Record<string, string | undefined>, signal?: AbortSignal) =>
  readJson<T>(
    `/api/spec-kit?${new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1]))}`,
    'Spec Kit could not be read',
    signal,
  )

export const webSpecKit: PluginSpecKitService = {
  read: (cwd, session, signal) => read({ cwd, session }, signal),
  artifact: (cwd, path, signal) => read({ cwd, path }, signal),
  act: (cwd, action) => act({ cwd, action }),
  teamPlan: (cwd, feature) => read({ cwd, team: feature }),
}
