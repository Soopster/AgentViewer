// The small SQLite stores some plugins keep per repository (plans, diff reviews, project memory).
// Every repository browsed is asked for its rows, so a read creates nothing and few stay open:
// thousands of empty databases came of opening one to find it empty.
import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

export type RepositoryDatabase = {
  exec(sql: string): void
  close(): void
  prepare(sql: string): { get(...args: (string | number)[]): unknown; all(...args: (string | number)[]): unknown[]; run(...args: (string | number)[]): unknown }
}

const MAX_OPEN = 4

let driver: Promise<(file: string) => RepositoryDatabase> | undefined
// Neither module may be seen by a bundler.
const opener = () =>
  (driver ??= (async () => {
    if (process.versions.bun) {
      const { Database } = await (0, eval)('import("bun:sqlite")')
      return (file: string) => new Database(file, { create: true }) as RepositoryDatabase
    }
    const { DatabaseSync } = await (0, eval)('import("node:sqlite")')
    return (file: string) => new DatabaseSync(file) as RepositoryDatabase
  })())

export function createRepositoryDatabases(prepare: (db: RepositoryDatabase) => void) {
  /** Least recently used first. */
  const open = new Map<string, RepositoryDatabase>()
  return {
    has: (file: string) => open.has(file) || existsSync(/* turbopackIgnore: true */ file),
    /** `run` is synchronous, so nothing closes the database under it. A read passes `absent`: its answer where there is no file. */
    async use<T>(file: string, run: (db: RepositoryDatabase) => T, absent?: () => T): Promise<T> {
      if (absent && !this.has(file)) return absent()
      const connect = await opener()
      let db = open.get(file)
      if (!db) {
        mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
        db = connect(file)
        try {
          chmodSync(file, 0o600)
          db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL')
          prepare(db)
        } catch (error) {
          db.close()
          throw error
        }
      }
      open.delete(file)
      open.set(file, db)
      for (const [oldest, other] of open) {
        if (open.size <= MAX_OPEN) break
        open.delete(oldest)
        other.close()
      }
      return run(db)
    },
  }
}

export function writeTransaction<T>(db: RepositoryDatabase, run: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
