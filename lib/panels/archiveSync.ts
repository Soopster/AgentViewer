// One archive across machines through a folder you already sync (Dropbox, a git
// repository, a network share): each machine writes its own records there and
// the reports include everyone else's.
import { readdir } from 'node:fs/promises'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import { readPostgresRecords } from '../archive/replica'
import { ARCHIVE_VERSION, readArchive } from '../archive/store'
import type { ArchiveRecord } from '../archive/types'
import { panelPath, readJson, writeJson } from './jsonFile'
import type { PanelModule } from './types'

type SyncConfig = { folder: string; machine: string }
type Shared = { version: number; machine: string; at: number; records: ArchiveRecord[] }
const config = () => panelPath('sync.json')
export const readSyncConfig = () => readJson<SyncConfig | null>(config(), null)

export async function configureSync(value: string): Promise<string> {
  const folder = path.resolve(value.trim().replace(/^~(?=\/|$)/, homedir()))
  await writeJson(config(), { folder, machine: hostname().replace(/[^A-Za-z0-9._-]/g, '-') })
  return `Syncing through ${folder}`
}

export async function publishRecords(): Promise<number> {
  const settings = await readSyncConfig()
  if (!settings) throw new Error('Choose a folder first.')
  const records = Object.values((await readArchive()).records)
  await writeJson(path.join(settings.folder, `agent-viewer-${settings.machine}.json`), { version: ARCHIVE_VERSION, machine: settings.machine, at: Date.now(), records } satisfies Shared)
  return records.length
}

export async function readOtherMachines(): Promise<Shared[]> {
  const settings = await readSyncConfig().catch(() => null)
  if (!settings) return []
  const names = await readdir(settings.folder).catch(() => [] as string[])
  const files = names.filter((name) => /^agent-viewer-.+\.json$/.test(name) && name !== `agent-viewer-${settings.machine}.json`)
  const shared = await Promise.all(files.map((name) => readJson<Shared | null>(path.join(settings.folder, name), null).catch(() => null)))
  return shared.filter((entry): entry is Shared => entry?.version === ARCHIVE_VERSION && Array.isArray(entry.records))
}

const DATABASE_TTL_MS = 60_000
let database: { url: string; at: number; records: ArchiveRecord[] } | null = null

/** Records a team pushed to the database named by AGENT_VIEWER_ARCHIVE_DATABASE. */
async function databaseRecords(): Promise<ArchiveRecord[]> {
  const url = process.env.AGENT_VIEWER_ARCHIVE_DATABASE
  if (!url) return []
  if (database?.url === url && Date.now() - database.at < DATABASE_TTL_MS) return database.records
  const records = await readPostgresRecords(url)
  database = { url, at: Date.now(), records }
  return records
}

/** This machine's records first: a session both hold is counted once. */
export async function withOtherMachines(own: ArchiveRecord[]): Promise<ArchiveRecord[]> {
  const merged = new Map(own.map((record) => [record.key, record]))
  for (const machine of await readOtherMachines()) for (const record of machine.records) if (!merged.has(record.key)) merged.set(record.key, record)
  for (const record of await databaseRecords()) if (!merged.has(record.key)) merged.set(record.key, record)
  return [...merged.values()]
}

export const archiveSync: PanelModule = {
  async read() {
    const settings = await readSyncConfig()
    const machines = await readOtherMachines()
    return {
      title: 'Machine sync',
      note: settings ? `${settings.folder} · this machine is ${settings.machine}` : 'Choose a folder your machines share. Session titles and report data are written there.',
      rows: machines.map((machine) => ({ id: machine.machine, label: machine.machine, detail: `${machine.records.length} sessions, included in the reports`, right: new Date(machine.at).toLocaleString() })),
      actions: [
        { id: 'configure', key: 'c', label: 'Choose folder', input: 'Shared folder — session data is written to it' },
        ...(settings ? [{ id: 'publish', key: 'p', label: 'Publish this machine' }] : []),
      ],
    }
  },
  async act({ action, value }) {
    if (action === 'configure' && value) { await configureSync(value); return `Published ${await publishRecords()} sessions` }
    if (action === 'publish') return `Published ${await publishRecords()} sessions`
    throw new Error('Unknown action')
  },
}
