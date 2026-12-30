// Sessions moved to the trash: hidden from lists and reports, untouched in the
// provider's store until deleted from the trash.
import { stat } from 'node:fs/promises'
import { persistedSessionKey } from '../session-index/identity'
import type { Session } from '../types'
import { panelPath, readJson, updateJson } from './jsonFile'

export type Trashed = {
  provider: NonNullable<Session['provider']>
  sessionId: string
  providerInstanceId?: string
  title: string
  cwd: string | null
  at: number
}
export type Trash = Record<string, Trashed>

const file = () => panelPath('trash.json')
let cached: { file: string; stamp: number; trash: Trash } | null = null

export const trashKey = (provider: Trashed['provider'], sessionId: string, instance?: string) => persistedSessionKey(provider, sessionId, instance)

export async function readTrash(): Promise<Trash> {
  const path = file()
  const stamp = await stat(path).then(
    (info) => info.mtimeMs,
    () => 0,
  )
  if (!stamp) return {}
  if (cached?.file !== path || cached.stamp !== stamp) cached = { file: path, stamp, trash: await readJson<Trash>(path, {}) }
  return cached.trash
}

export async function addToTrash(entries: Trashed[]): Promise<void> {
  await updateJson<Trash>(file(), {}, (trash) => ({
    ...trash,
    ...Object.fromEntries(entries.map((entry) => [trashKey(entry.provider, entry.sessionId, entry.providerInstanceId), entry])),
  }))
}

export async function removeFromTrash(keys: string[]): Promise<void> {
  await updateJson<Trash>(file(), {}, (trash) => Object.fromEntries(Object.entries(trash).filter(([key]) => !keys.includes(key))))
}

export async function withoutTrashed<T extends Session>(sessions: T[]): Promise<T[]> {
  const trash = await readTrash().catch(() => ({}) as Trash)
  if (!Object.keys(trash).length) return sessions
  return sessions.filter((session) => !trash[trashKey(session.provider ?? 'claude', session.sessionId, session.providerInstanceId)])
}
