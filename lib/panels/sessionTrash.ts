import { readArchive } from '../archive/store'
import type { ArchiveRecord } from '../archive/types'
import { addToTrash, readTrash, removeFromTrash, trashKey, type Trashed } from './trashStore'
import type { PanelModule } from './types'

export type PruneFilter = { agent?: string; project?: string; before?: string; maxMessages?: number; firstMessage?: string }

/** Sessions matching every filter given. At least one filter is required. */
export function pruneMatches(records: ArchiveRecord[], filter: PruneFilter): ArchiveRecord[] {
  if (Object.values(filter).every((value) => value === undefined || value === '')) throw new Error('Give at least one filter.')
  const before = filter.before ? Date.parse(`${filter.before}T00:00:00`) : null
  if (before !== null && !Number.isFinite(before)) throw new Error('The date is YYYY-MM-DD.')
  return records.filter(
    (record) =>
      (!filter.agent || record.provider === filter.agent) &&
      (!filter.project || record.cwd?.includes(filter.project)) &&
      (before === null || (record.endedAt ?? record.modified) < before) &&
      (filter.maxMessages === undefined || record.prompts <= filter.maxMessages) &&
      (!filter.firstMessage || record.title.startsWith(filter.firstMessage)),
  )
}

export const trashedFrom = (record: ArchiveRecord): Trashed => ({
  provider: record.provider,
  sessionId: record.sessionId,
  providerInstanceId: record.providerInstanceId,
  title: record.title,
  cwd: record.cwd,
  at: Date.now(),
})

/** Deletes from the provider's own store. Returns what could not be deleted. */
export async function deleteTrashed(keys: string[]): Promise<{ deleted: number; failed: string[] }> {
  const trash = await readTrash()
  const { deleteViewSession } = await import('../sessionReads')
  const done: string[] = []
  const failed: string[] = []
  for (const key of keys) {
    const entry = trash[key]
    if (!entry) continue
    try {
      await deleteViewSession(entry.sessionId, entry.provider)
      done.push(key)
    } catch (error) {
      failed.push(`${entry.title}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (done.length) await removeFromTrash(done)
  return { deleted: done.length, failed }
}

const deletedLine = ({ deleted, failed }: { deleted: number; failed: string[] }) =>
  `Deleted ${deleted}${failed.length ? ` · ${failed.length} could not be deleted (${failed[0]})` : ''}`

export const sessionTrash: PanelModule = {
  async read({ session }) {
    const trash = Object.entries(await readTrash()).sort((a, b) => b[1].at - a[1].at)
    const here = session && !trash.some(([key]) => key === trashKey(session.provider, session.sessionId, session.providerInstanceId))
    return {
      title: 'Session trash',
      note: 'Trashed sessions are hidden from lists and reports. Their files stay until you delete them here.',
      rows: trash.map(([id, entry]) => ({
        id,
        label: entry.title || entry.sessionId,
        detail: `${entry.provider} · ${entry.cwd ?? ''}`,
        right: new Date(entry.at).toLocaleDateString(),
      })),
      actions: [
        ...(here ? [{ id: 'add', key: 't', label: 'Trash the open session', confirm: `Move “${session.title || session.sessionId}” to the trash?` }] : []),
        { id: 'restore', key: 'r', label: 'Restore', row: true },
        {
          id: 'delete',
          key: 'd',
          label: 'Delete permanently',
          row: true,
          confirm: 'This deletes the session from the agent’s own history. It cannot be undone.',
        },
        { id: 'empty', key: 'E', label: 'Empty trash', confirm: `Permanently delete all ${trash.length} trashed sessions? This cannot be undone.` },
      ],
    }
  },
  async act({ action, id, session }) {
    if (action === 'add') {
      if (!session) throw new Error('Open a session first.')
      const record = (await readArchive()).records[trashKey(session.provider, session.sessionId, session.providerInstanceId)]
      await addToTrash([record ? trashedFrom(record) : { ...session, title: session.title ?? session.sessionId, cwd: null, at: Date.now() }])
      return 'Moved to the trash'
    }
    if (action === 'restore' && id) {
      await removeFromTrash([id])
      return 'Restored'
    }
    if (action === 'delete' && id) return deletedLine(await deleteTrashed([id]))
    if (action === 'empty') return deletedLine(await deleteTrashed(Object.keys(await readTrash())))
    throw new Error('Unknown action')
  },
}
