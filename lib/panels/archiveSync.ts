// One archive across machines through a folder you already sync (Dropbox, a git
// repository, a network share): each machine writes its own records there and
// the reports include everyone else's.
import { execFile } from 'node:child_process'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { homedir, hostname } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { readPostgresRecords } from '../archive/replica'
import { ARCHIVE_VERSION, readArchive } from '../archive/store'
import type { ArchiveRecord } from '../archive/types'
import { panelPath, readJson, writeJson } from './jsonFile'
import type { PanelModule } from './types'

type SyncConfig = { folder: string; machine: string }
type Shared = { version: number; machine: string; at: number; records: ArchiveRecord[] }
const config = () => panelPath('sync.json')
export const readSyncConfig = () => readJson<SyncConfig | null>(config(), null)

const run = promisify(execFile)
const isBucket = (folder: string) => folder.startsWith('s3://')
const aws = (...args: string[]) => run('aws', ['s3', ...args, '--only-show-errors'], { timeout: 120_000 })

export async function configureSync(value: string): Promise<string> {
  const folder = isBucket(value.trim()) ? value.trim().replace(/\/+$/, '') : path.resolve(value.trim().replace(/^~(?=\/|$)/, homedir()))
  await writeJson(config(), { folder, machine: hostname().replace(/[^A-Za-z0-9._-]/g, '-') })
  return `Syncing through ${folder}`
}

export async function publishRecords(): Promise<number> {
  const settings = await readSyncConfig()
  if (!settings) throw new Error('Choose a folder first.')
  const records = Object.values((await readArchive()).records)
  const name = `brumby-${settings.machine}.json`
  const local = isBucket(settings.folder) ? panelPath('bucket-upload', name) : path.join(settings.folder, name)
  await writeJson(local, { version: ARCHIVE_VERSION, machine: settings.machine, at: Date.now(), records } satisfies Shared)
  if (isBucket(settings.folder)) await aws('cp', local, `${settings.folder}/${name}`).finally(() => rm(local, { force: true }))
  return records.length
}

let fetched: { folder: string; at: number } | null = null

/** A bucket is mirrored locally, at most once a minute. */
async function localFolder(folder: string): Promise<string> {
  if (!isBucket(folder)) return folder
  const mirror = panelPath('bucket')
  if (fetched?.folder !== folder || Date.now() - fetched.at > 60_000) {
    await mkdir(mirror, { recursive: true })
    await aws('sync', folder, mirror, '--exclude', '*', '--include', 'brumby-*.json').catch(() => {})
    fetched = { folder, at: Date.now() }
  }
  return mirror
}

async function machinesIn(folder: string, own?: string): Promise<Shared[]> {
  const names = await readdir(folder).catch(() => [] as string[])
  const files = names.filter((name) => /^brumby-.+\.json$/.test(name) && name !== own)
  const shared = await Promise.all(files.map((name) => readJson<Shared | null>(path.join(folder, name), null).catch(() => null)))
  return shared.filter((entry): entry is Shared => entry?.version === ARCHIVE_VERSION && Array.isArray(entry.records))
}

export async function readOtherMachines(): Promise<Shared[]> {
  const settings = await readSyncConfig().catch(() => null)
  const pulled = await machinesIn(panelPath('pulled'))
  return settings ? [...pulled, ...(await machinesIn(await localFolder(settings.folder), `brumby-${settings.machine}.json`))] : pulled
}

/** This machine's records as one document, for `sync pull` on another machine. */
export async function dumpRecords(): Promise<Shared> {
  return { version: ARCHIVE_VERSION, machine: hostname(), at: Date.now(), records: Object.values((await readArchive()).records) }
}

/** Reads another machine's records over SSH; brumby must be installed there. */
export async function pullMachine(host: string): Promise<number> {
  if (!/^[A-Za-z0-9_][A-Za-z0-9._@-]*$/.test(host)) throw new Error('Give a host as name or user@name.')
  const { stdout } = await run('ssh', ['--', host, 'brumby', 'sync', 'dump'], { timeout: 600_000, maxBuffer: 512 * 1024 * 1024 })
  const shared = JSON.parse(stdout) as Shared
  if (shared?.version !== ARCHIVE_VERSION || !Array.isArray(shared.records)) throw new Error(`${host} runs a different version; update both.`)
  await writeJson(panelPath('pulled', `brumby-${host}.json`), { ...shared, machine: host })
  return shared.records.length
}

const DATABASE_TTL_MS = 60_000
let database: { url: string; at: number; records: ArchiveRecord[] } | null = null

/** Records a team pushed to the database named by BRUMBY_ARCHIVE_DATABASE. */
async function databaseRecords(): Promise<ArchiveRecord[]> {
  const url = process.env.BRUMBY_ARCHIVE_DATABASE
  if (!url) return []
  if (database?.url === url && Date.now() - database.at < DATABASE_TTL_MS) return database.records
  const records = await readPostgresRecords(url)
  database = { url, at: Date.now(), records }
  return records
}

/** This machine's records first: a session both hold is counted once. */
export async function withOtherMachines(own: ArchiveRecord[]): Promise<ArchiveRecord[]> {
  const merged = new Map(own.map((record) => [record.key, record]))
  for (const machine of await readOtherMachines())
    for (const record of machine.records) if (!merged.has(record.key)) merged.set(record.key, { ...record, machine: machine.machine })
  for (const record of await databaseRecords()) if (!merged.has(record.key)) merged.set(record.key, record)
  return [...merged.values()]
}

export const archiveSync: PanelModule = {
  async read() {
    const settings = await readSyncConfig()
    const machines = await readOtherMachines()
    return {
      title: 'Machine sync',
      note: settings
        ? `${settings.folder} · this machine is ${settings.machine}`
        : 'Choose a folder your machines share. Session titles and report data are written there.',
      rows: machines.map((machine) => ({
        id: machine.machine,
        label: machine.machine,
        detail: `${machine.records.length} sessions, included in the reports`,
        right: new Date(machine.at).toLocaleString(),
      })),
      actions: [
        { id: 'configure', key: 'c', label: 'Choose folder', input: 'Shared folder — session data is written to it' },
        ...(settings ? [{ id: 'publish', key: 'p', label: 'Publish this machine' }] : []),
        { id: 'pull', key: 's', label: 'Pull over SSH', input: 'user@host' },
      ],
    }
  },
  async act({ action, value }) {
    if (action === 'configure' && value) {
      await configureSync(value)
      return `Published ${await publishRecords()} sessions`
    }
    if (action === 'pull' && value) return `Read ${await pullMachine(value.trim())} sessions from ${value.trim()}`
    if (action === 'publish') return `Published ${await publishRecords()} sessions`
    throw new Error('Unknown action')
  },
}
