// The derived records on disk. Shared by every process (TUI, daemon, CLI), so
// writes are a locked read-merge-write through a temporary file.
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import type { ArchiveRecord } from './types'

/** Bump when `deriveRecord` changes what it records: older records are re-read. */
export const ARCHIVE_VERSION = 6

export type ArchiveState = { version: number; finishedAt: number | null; records: Record<string, ArchiveRecord> }

export function archiveDirectory(): string {
  return process.env.AGENT_VIEWER_ARCHIVE_DIR || path.join(homedir(), '.agent-viewer', 'archive')
}

export function archiveFile(): string {
  // Sessions of every project, so one archive per user whatever directory a client starts in.
  return path.join(archiveDirectory(), 'records.json')
}

const empty = (): ArchiveState => ({ version: ARCHIVE_VERSION, finishedAt: null, records: {} })

// The parsed file is kept while it has not changed: reports are read far more often than written.
let cached: { file: string; stamp: string; state: ArchiveState } | null = null

export async function readArchive(): Promise<ArchiveState> {
  const file = archiveFile()
  try {
    const info = await stat(file)
    const stamp = `${info.mtimeMs}:${info.size}:${info.ino}`
    if (cached?.file === file && cached.stamp === stamp) return cached.state
    const parsed = JSON.parse(await readFile(file, 'utf8')) as ArchiveState
    const state = parsed?.version === ARCHIVE_VERSION && parsed.records ? parsed : empty()
    cached = { file, stamp, state }
    return state
  } catch {
    return empty()
  }
}

export async function updateArchive(change: (state: ArchiveState) => void): Promise<void> {
  const file = archiveFile()
  await mkdir(path.dirname(file), { recursive: true })
  await withFileLock(file, async () => {
    cached = null
    const current = await readArchive()
    const state: ArchiveState = { ...current, records: { ...current.records } }
    change(state)
    const temporary = `${file}.${process.pid}.tmp`
    await writeFile(temporary, JSON.stringify(state), { mode: 0o600 })
    await rename(temporary, file)
    cached = null
  })
}
