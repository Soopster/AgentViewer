// Small per-user JSON files shared by the TUI, daemon and CLI.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import { archiveDirectory } from '../archive/store'

export const panelPath = (...parts: string[]) => path.join(archiveDirectory(), ...parts)

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch (error) {
    // A file that is there but unreadable must not be overwritten with nothing.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw error
  }
}

export async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 })
  await rename(temporary, file)
}

export async function updateJson<T>(file: string, fallback: T, change: (value: T) => T): Promise<T> {
  await mkdir(path.dirname(file), { recursive: true })
  return withFileLock(file, async () => {
    const next = change(await readJson(file, fallback))
    await writeJson(file, next)
    return next
  })
}
