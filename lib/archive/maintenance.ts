// Size, integrity and compaction of the app's own databases and archive files.
import { stat, readdir } from 'node:fs/promises'
import path from 'node:path'
import { archiveDirectory } from './store'

export type DatabaseFile = { path: string; bytes: number }

async function size(file: string): Promise<number> {
  return stat(file).then(
    (info) => info.size,
    () => 0,
  )
}

export async function databaseFiles(dataDirectory = path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data')): Promise<DatabaseFile[]> {
  const found: DatabaseFile[] = []
  const walk = async (directory: string, depth: number) => {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(directory, entry.name)
      if (entry.isDirectory()) {
        if (depth < 3) await walk(full, depth + 1)
      } else if (/\.(sqlite|db)$/.test(entry.name)) found.push({ path: full, bytes: (await size(full)) + (await size(`${full}-wal`)) })
    }
  }
  await walk(dataDirectory, 0)
  await walk(archiveDirectory(), 0)
  return found.sort((a, b) => b.bytes - a.bytes)
}

type Database = { exec: (sql: string) => void; prepare: (sql: string) => { all: () => Record<string, unknown>[] }; close: () => void }

async function open(file: string): Promise<Database> {
  // Hidden from Turbopack, which rewrites node:sqlite (see lib/sessionPersistence.ts).
  const sqlite = (await (0, eval)('import("node:sqlite")')) as { DatabaseSync: new (file: string) => Database }
  const database = new sqlite.DatabaseSync(file)
  database.exec('PRAGMA busy_timeout = 5000')
  return database
}

export async function checkDatabase(file: string): Promise<string> {
  const database = await open(file)
  try {
    return database
      .prepare('PRAGMA quick_check')
      .all()
      .map((row) => String(Object.values(row)[0]))
      .join('; ')
  } finally {
    database.close()
  }
}

/** VACUUM keeps every row; it only gives back free pages. */
export async function compactDatabase(file: string): Promise<{ before: number; after: number }> {
  const before = (await size(file)) + (await size(`${file}-wal`))
  const database = await open(file)
  try {
    database.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    database.exec('VACUUM')
    database.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    database.close()
  }
  return { before, after: (await size(file)) + (await size(`${file}-wal`)) }
}
