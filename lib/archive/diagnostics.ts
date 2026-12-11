// Failures that happened outside an agent session (a worker, a cron job), for the friction log.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import { redactText } from './secrets'
import { archiveDirectory } from './store'

export type Diagnostic = { id: string; at: number; source: string; message: string }

const KEEP = 2000
const file = () => path.join(archiveDirectory(), 'diagnostics.json')

export async function readDiagnostics(): Promise<Diagnostic[]> {
  try {
    const parsed = JSON.parse(await readFile(file(), 'utf8')) as Diagnostic[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** Reusing an id with the same content returns the first event, so a retry is not counted twice. */
export async function appendDiagnostic(input: { source: string; message: string; at?: number; id?: string }, now = Date.now()): Promise<Diagnostic> {
  const source = input.source.trim()
  const message = redactText(input.message.trim()).text
  if (!source || source.length > 64) throw new Error('Give a source of up to 64 characters.')
  if (!message || message.length > 500) throw new Error('Give a message of up to 500 characters.')
  const at = input.at ?? now
  if (!Number.isFinite(at) || at <= 0 || at > now + 5 * 60_000) throw new Error('--at must be a time no more than five minutes ahead.')
  await mkdir(archiveDirectory(), { recursive: true })
  return withFileLock(file(), async () => {
    const all = await readDiagnostics()
    const found = input.id ? all.find((entry) => entry.id === input.id) : undefined
    if (found) {
      if (found.source !== source || found.message !== message) throw new Error('That id already records something else.')
      return found
    }
    const entry = { id: input.id || randomUUID(), at, source, message }
    await writeFile(file(), JSON.stringify([entry, ...all].slice(0, KEEP)), { mode: 0o600 })
    return entry
  })
}
