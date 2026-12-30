// Transcripts ready to show, kept on disk.
//
// Opening a session parses its whole transcript, threads it and formats every card, and most
// sessions opened have not changed since the last time. What the reader was sent is kept here
// with the transcript's revision (SessionAdapter.readTranscriptRevision), and sent again while the
// provider still reports that revision. It is only ever a copy: nothing is lost by deleting it.
import { createHash } from 'node:crypto'
import { chmod, mkdir, open, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import path from 'node:path'

const DIRECTORY = path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'prepared-transcripts')
export const PREPARED_TOTAL_BYTES = 192 * 1024 * 1024
/** One transcript may not push out most of the others. */
export const PREPARED_FILE_BYTES = 24 * 1024 * 1024
const PRUNE_EVERY = 16

const short = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 24)
const sessionPrefix = (sessionId: string) => `${short(sessionId)}-`

export type PreparedKey = { sessionId: string; variant: string }
const fileFor = ({ sessionId, variant }: PreparedKey) => path.join(/* turbopackIgnore: true */ DIRECTORY, `${sessionPrefix(sessionId)}${short(variant)}`)

export async function readPreparedTranscript(key: PreparedKey): Promise<Uint8Array | null> {
  const file = fileFor(key)
  try {
    const bytes = await readFile(/* turbopackIgnore: true */ file)
    // The oldest by this date go first.
    void utimes(file, new Date(), new Date()).catch(() => {})
    return bytes
  } catch {
    return null
  }
}

/** For a reader that takes a file part by part, so that a long one is never in memory twice. */
export async function openPreparedTranscript<T>(key: PreparedKey, read: (file: FileHandle, name: string) => Promise<T>): Promise<T | null> {
  const file = fileFor(key)
  try {
    const handle = await open(/* turbopackIgnore: true */ file)
    try {
      const answer = await read(handle, file)
      void utimes(file, new Date(), new Date()).catch(() => {})
      return answer
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

let writes = 0
export async function writePreparedTranscript(key: PreparedKey, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength > PREPARED_FILE_BYTES) return
  const file = fileFor(key)
  const partial = `${file}.${process.pid}.${++writes}.tmp`
  try {
    await mkdir(DIRECTORY, { recursive: true, mode: 0o700 })
    await writeFile(partial, bytes, { mode: 0o600 })
    await rename(partial, file)
  } catch {
    await rm(partial, { force: true }).catch(() => {})
    return
  }
  if (writes % PRUNE_EVERY === 1) await prunePreparedTranscripts()
}

async function files() {
  const names = await readdir(DIRECTORY).catch(() => [] as string[])
  const found = await Promise.all(
    names.map(async (name) => {
      const file = path.join(DIRECTORY, name)
      const info = await stat(file).catch(() => null)
      return info ? [{ file, size: info.size, used: info.mtimeMs }] : []
    }),
  )
  return found.flat().sort((a, b) => b.used - a.used)
}

export async function prunePreparedTranscripts(limit = PREPARED_TOTAL_BYTES): Promise<void> {
  await chmod(DIRECTORY, 0o700).catch(() => {})
  let total = 0
  for (const { file, size } of await files()) {
    total += size
    if (total > limit) await rm(file, { force: true }).catch(() => {})
  }
}

/** A deleted session's conversation must not outlive it here. */
export async function forgetPreparedTranscripts(sessionId?: string): Promise<void> {
  if (sessionId === undefined) return rm(DIRECTORY, { recursive: true, force: true })
  const prefix = sessionPrefix(sessionId)
  const names = await readdir(DIRECTORY).catch(() => [] as string[])
  await Promise.all(names.filter((name) => name.startsWith(prefix)).map((name) => rm(path.join(DIRECTORY, name), { force: true })))
}
